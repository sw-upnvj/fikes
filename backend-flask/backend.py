import os
import re
import time
import json
import secrets
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from functools import wraps
from datetime import datetime, timedelta, timezone
from flask import Flask, request, jsonify
from flask_cors import CORS
from google.oauth2 import service_account, id_token as google_id_token
from google.auth.transport import requests as google_requests
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
import requests

app = Flask(__name__)

# CORS: bisa dibatasi lewat env CORS_ORIGINS (pisah dengan koma), default * untuk kompatibilitas Ngrok/LiveServer
_cors_env = os.environ.get('CORS_ORIGINS', '*').strip()
_cors_origins = '*' if _cors_env == '*' else [o.strip() for o in _cors_env.split(',') if o.strip()]
CORS(app, resources={
    r"/*": {
        "origins": _cors_origins,
        "allow_headers": ["Content-Type", "Authorization", "ngrok-skip-browser-warning"],
        "methods": ["GET", "POST", "OPTIONS"]
    }
})

# ========== KONFIGURASI ==========
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CREDENTIALS_FILE = os.environ.get(
    'GOOGLE_APPLICATION_CREDENTIALS',
    os.path.join(BASE_DIR, 'credentials', 'google_credentials.json')
)
GOOGLE_CLIENT_ID = os.environ.get(
    'GOOGLE_CLIENT_ID',
    '25545982602-uf1e2dgiki7d337l65oe2t559b2oat3b.apps.googleusercontent.com'
)
ALLOWED_DOMAINS = ('upnvj.ac.id', 'mahasiswa.upnvj.ac.id')
SESSION_MAX_AGE = 7 * 24 * 60 * 60  # 7 hari
WIB = timezone(timedelta(hours=7))

def _load_or_create_secret():
    env_secret = os.environ.get('FLASK_SECRET_KEY')
    if env_secret:
        return env_secret
    secret_path = os.path.join(BASE_DIR, '.flask_secret')
    try:
        if os.path.exists(secret_path):
            with open(secret_path, 'r', encoding='utf-8') as f:
                val = f.read().strip()
                if val:
                    return val
        val = secrets.token_urlsafe(48)
        with open(secret_path, 'w', encoding='utf-8') as f:
            f.write(val)
        return val
    except Exception:
        return secrets.token_urlsafe(48)

SECRET_KEY = _load_or_create_secret()
_serializer = URLSafeTimedSerializer(SECRET_KEY, salt='fikes-session-v1')

# ✅ DAFTAR URL (SAAT INI 1 DULU)
APPS_SCRIPT_URLS = {
    "GMeet 1": "https://script.google.com/macros/s/AKfycbz-Szf7PXSSJPSEAddGSfGksyjU49d_U0ASyepGZszXDtV9pQPmbb5-2yHh3197X-DmgA/exec"
}

AKUN_MAP = {
    "GMeet 1":  "zoomfikes@upnvj.ac.id",
    "GMeet 2":  "zoomfikes2@upnvj.ac.id",
    "GMeet 3":  "zoomfikes3@upnvj.ac.id",
    "GMeet 4":  "zoomfikes4@upnvj.ac.id",
    "GMeet 5":  "zoomfikes5@upnvj.ac.id",
    "GMeet 6":  "zoomfikes6@upnvj.ac.id",
    "GMeet 7":  "zoomfikes7@upnvj.ac.id",
    "GMeet 8":  "zoomfikes8@upnvj.ac.id",
    "GMeet 9":  "zoomfikes9@upnvj.ac.id",
    "GMeet 10": "zoomfikes10@upnvj.ac.id",
    "GMeet 11": "zoomfikes11@upnvj.ac.id",
}

AKUN_LOCKS = {akun: threading.Lock() for akun in AKUN_MAP}

# Kredensial Calendar
creds = None
try:
    scopes = ['https://www.googleapis.com/auth/calendar', 'https://www.googleapis.com/auth/calendar.events']
    creds = service_account.Credentials.from_service_account_file(CREDENTIALS_FILE, scopes=scopes)
except Exception as e:
    print(f"❌ Gagal memuat credentials Calendar: {e}")

# ========== HELPER AUTH & VALIDASI ==========
def verify_google_token(token_str):
    info = google_id_token.verify_oauth2_token(
        token_str,
        google_requests.Request(),
        GOOGLE_CLIENT_ID
    )
    email = (info.get('email') or '').strip().lower()
    if not info.get('email_verified') or not any(email.endswith('@' + d) for d in ALLOWED_DOMAINS):
        raise ValueError('Email bukan domain UPNVJ yang terverifikasi.')
    return email, info

def create_session_token(user_dict):
    return _serializer.dumps({
        'email': user_dict['email'].lower(),
        'nama': user_dict['nama'],
        'role': user_dict.get('role', 'User')
    })

def require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        auth_header = request.headers.get('Authorization', '')
        if not auth_header.startswith('Bearer '):
            return jsonify({"success": False, "error": "UNAUTHORIZED", "message": "Sesi tidak ditemukan. Silakan login terlebih dahulu."}), 401
        token = auth_header[7:].strip()
        if not token:
            return jsonify({"success": False, "error": "UNAUTHORIZED", "message": "Token kosong."}), 401

        try:
            user_data = _serializer.loads(token, max_age=SESSION_MAX_AGE)
            request.current_user = user_data
            return fn(*args, **kwargs)
        except (SignatureExpired, BadSignature):
            pass

        # Fallback: jika client mengirim Google id_token yang masih fresh
        try:
            email, _ = verify_google_token(token)
            hasil = cek_login_sheets(email)
            if not hasil.get('success'):
                return jsonify({"success": False, "error": "UNAUTHORIZED", "message": "Akun belum terdaftar."}), 401
            request.current_user = hasil['user']
            return fn(*args, **kwargs)
        except Exception:
            return jsonify({"success": False, "error": "UNAUTHORIZED", "message": "Sesi telah berakhir. Silakan login ulang."}), 401
    return wrapper

def validate_date_time(tanggal, jam_mulai, jam_selesai):
    if not tanggal or not jam_mulai or not jam_selesai:
        return None, None, "Tanggal, jam mulai, dan jam selesai wajib diisi."
    if not re.match(r'^\d{4}-\d{2}-\d{2}$', tanggal):
        return None, None, "Format tanggal tidak valid (YYYY-MM-DD)."
    if not re.match(r'^\d{2}:\d{2}$', jam_mulai) or not re.match(r'^\d{2}:\d{2}$', jam_selesai):
        return None, None, "Format jam tidak valid (HH:MM)."
    try:
        start_dt = datetime.strptime(f"{tanggal} {jam_mulai}", "%Y-%m-%d %H:%M").replace(tzinfo=WIB)
        end_dt = datetime.strptime(f"{tanggal} {jam_selesai}", "%Y-%m-%d %H:%M").replace(tzinfo=WIB)
    except ValueError:
        return None, None, "Tanggal atau jam tidak valid."
    if start_dt >= end_dt:
        return None, None, "Jam selesai harus lebih lambat dari jam mulai."
    return start_dt, end_dt, None

def _is_event_owner(ev, user):
    desc = (ev.get('description') or '').lower()
    email = (user.get('email') or '').lower()
    role = (user.get('role') or '').lower()
    if role == 'admin':
        return True
    return bool(email) and (email in desc)

# ========== 1. FUNGSI DATABASE (LOGIN & REFRESH) ==========
def cek_login_sheets(email_input):
    try:
        url_login = APPS_SCRIPT_URLS["GMeet 1"]
        resp = requests.get(f"{url_login}?action=checkUser", params={"email": email_input}, timeout=10)
        data = resp.json()

        if data.get("registered"):
            return {
                "success": True,
                "user": {
                    "email": data["user"]["email"],
                    "nama": data["user"]["name"],
                    "role": data["user"]["role"]
                }
            }
        else:
            return {"success": False, "error": "BELUM_TERDAFTAR", "message": "Email belum terdaftar."}
    except Exception as e:
        print(f"Error cek_login_sheets: {e}")
        return {"success": False, "message": "Gagal menghubungi database user."}

@app.route('/api/login', methods=['POST'])
def login():
    data = request.json or {}
    token = data.get('id_token')
    if not token:
        return jsonify({"success": False, "message": "id_token wajib disertakan"}), 400

    try:
        verified_email, _ = verify_google_token(token)
    except Exception:
        return jsonify({"success": False, "error": "INVALID_TOKEN", "message": "Token Google tidak valid atau kedaluwarsa."}), 401

    hasil = cek_login_sheets(verified_email)
    if hasil["success"]:
        session_token = create_session_token(hasil["user"])
        return jsonify({"success": True, "user": hasil["user"], "token": session_token}), 200
    else:
        if hasil.get("error") == "BELUM_TERDAFTAR":
            return jsonify(hasil), 404
        return jsonify(hasil), 500

@app.route('/api/refresh-session', methods=['POST'])
@require_auth
def refresh_session():
    new_token = create_session_token(request.current_user)
    return jsonify({"success": True, "token": new_token, "user": request.current_user}), 200

# ========== 2. FUNGSI CEK JADWAL (PARALEL) ==========
def _cek_satu_akun(akun, email_akun, time_min, time_max, jam_mulai, jam_selesai, user):
    try:
        if creds is None:
            return akun, {"status": "error"}
        delegated_creds = creds.with_subject(email_akun)
        service = build('calendar', 'v3', credentials=delegated_creds, cache_discovery=False)

        events_result = service.events().list(
            calendarId='primary', timeMin=time_min, timeMax=time_max,
            singleEvents=True, orderBy='startTime'
        ).execute()

        events = events_result.get('items', [])
        if events:
            ev = events[0]
            topik = ev.get('summary', 'Tanpa Judul')
            desc = ev.get('description', '')
            is_milik_sendiri = any(_is_event_owner(e, user) for e in events)

            pic_name = "Tidak diketahui"
            if "oleh " in desc:
                pic_name = desc.split("oleh ", 1)[1].split(".", 1)[0].strip()

            meet_link = ev.get('hangoutLink', '')
            mc = ''
            if meet_link:
                m = re.search(r'meet\.google\.com/([a-z\-]+)', meet_link)
                if m:
                    mc = m.group(1)

            return akun, {
                "status": "terisi",
                "topik": topik,
                "pic": pic_name,
                "waktu": f"{jam_mulai} - {jam_selesai}",
                "is_milik_sendiri": is_milik_sendiri,
                "event_id": ev.get('id'),
                "meeting_code": mc,
                "total_bentrok": len(events)
            }
        return akun, {"status": "kosong"}
    except Exception as e:
        print(f"Error cek {akun}: {e}")
        return akun, {"status": "error"}

@app.route('/api/cek-jadwal', methods=['POST'])
@require_auth
def cek_jadwal():
    data = request.json or {}
    tanggal = (data.get('tanggal') or '').strip()
    jam_mulai = (data.get('jam_mulai') or '').strip()
    jam_selesai = (data.get('jam_selesai') or '').strip()

    _, _, err_msg = validate_date_time(tanggal, jam_mulai, jam_selesai)
    if err_msg:
        return jsonify({"success": False, "error": err_msg}), 400

    time_min = f"{tanggal}T{jam_mulai}:00+07:00"
    time_max = f"{tanggal}T{jam_selesai}:00+07:00"
    user = request.current_user

    hasil_jadwal = {}
    with ThreadPoolExecutor(max_workers=len(AKUN_MAP)) as executor:
        futures = [
            executor.submit(_cek_satu_akun, akun, email, time_min, time_max, jam_mulai, jam_selesai, user)
            for akun, email in AKUN_MAP.items()
        ]
        for fut in as_completed(futures):
            akun, status_obj = fut.result()
            hasil_jadwal[akun] = status_obj

    return jsonify({"success": True, "data": hasil_jadwal})

# ========== 3. FUNGSI BUAT MEETING ==========
@app.route('/api/buat-meeting', methods=['POST'])
def buat_meeting():
    data = request.json
    nama_akun = data.get('akun')
    tanggal = data.get('tanggal')
    jam_mulai = data.get('jam_mulai')
    jam_selesai = data.get('jam_selesai')
    topik = data.get('topik')
    pic = data.get('pic')
    email_pembuat = data.get('email_pembuat')

    email = AKUN_MAP.get(nama_akun)
    if not email: return jsonify({"success": False, "error": "Akun tidak valid"}), 400

    try:
        delegated_creds = creds.with_subject(email)
        service = build('calendar', 'v3', credentials=delegated_creds)

        event_body = {
            'summary': f"{topik} - ({pic})",
            'description': f'Dibuat via Web App FIKES oleh {pic} ({email_pembuat}).', 
            'start': {'dateTime': f"{tanggal}T{jam_mulai}:00", 'timeZone': 'Asia/Jakarta'},
            'end': {'dateTime': f"{tanggal}T{jam_selesai}:00", 'timeZone': 'Asia/Jakarta'},
            'conferenceData': {'createRequest': {'requestId': f"meet-{int(time.time())}-{email.split('@')[0]}", 'conferenceSolutionKey': {'type': 'hangoutsMeet'}}}
        }

        event = service.events().insert(calendarId='primary', body=event_body, conferenceDataVersion=1).execute()
        meet_link = event.get('hangoutLink', '')
        meeting_code = ''
        if meet_link:
            m = re.search(r'meet\.google\.com/([a-z\-]+)', meet_link)
            if m: meeting_code = m.group(1)

        link_absen = ""
        try:
            data_logbook = {
                "event_id": event.get('id'), "meeting_code": meeting_code, "email_pembuat": email_pembuat,
                "akun": nama_akun, "topik": topik, "tanggal": tanggal, "jam_mulai": jam_mulai,
                "jam_selesai": jam_selesai, "link": meet_link
            }
            
            payload_string = json.dumps(data_logbook)
            
            resp = requests.post(
                f"{APPS_SCRIPT_URLS['GMeet 1']}?action=gmeet_create", 
                data=payload_string,
                headers={"Content-Type": "application/json"}, 
                allow_redirects=True
            )
            
            print("=== BALASAN DARI APPS SCRIPT ===")
            print(resp.text)
            print("================================")

            try:
                resp_data = resp.json()
                # Jika Apps Script bilang gagal, kita print pesan errornya
                if not resp_data.get("success"):
                    print(f"❌ GAGAL DARI APPS SCRIPT: {resp_data.get('message')}")
                link_absen = resp_data.get("link_absen", "")
            except Exception as json_err:
                print(f"Gagal membaca format JSON: {json_err}")
                
        except Exception as e:
            print(f"⚠️ Gagal mencatat logbook: {e}")

        return jsonify({"success": True, "link": meet_link, "code": meeting_code, "email_akun": email, "link_absen": link_absen})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

# ========== 4. FUNGSI HAPUS MEETING ==========
@app.route('/api/hapus-meeting', methods=['POST'])
def hapus_meeting():
    data = request.json
    akun = data.get('akun')
    event_id = data.get('event_id')
    meeting_code = data.get('meeting_code', '')
    
    email = AKUN_MAP.get(akun)
    if not email or not event_id: return jsonify({"success": False, "error": "Data tidak valid"}), 400

    try:
        delegated_creds = creds.with_subject(email)
        service = build('calendar', 'v3', credentials=delegated_creds)
        service.events().delete(calendarId='primary', eventId=event_id).execute()

        try:
            # Pakai URL GMeet 1 untuk hapus logbook
            resp_hapus = requests.post(f"{APPS_SCRIPT_URLS['GMeet 1']}?action=gmeet_delete", json={"event_id": event_id, "meeting_code": meeting_code}, headers={"Content-Type": "application/json"}, allow_redirects=True)
            print("=== BALASAN HAPUS DARI APPS SCRIPT ===")
            print(resp_hapus.text)
            print("=====================================")
            print("✅ Status di Logbook diperbarui menjadi 'Dihapus'!")
        except Exception as e:
            print(f"⚠️ Gagal update Logbook: {e}")

        return jsonify({"success": True, "message": "Meeting dihapus"})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500

# ========== 5. FUNGSI RIWAYAT MEETING ==========
@app.route('/api/riwayat-meeting', methods=['POST'])
def riwayat_meeting():
    hasil = []
    time_min = (datetime.now() - timedelta(days=30)).isoformat() + 'Z'
    time_max = datetime.now().isoformat() + 'Z'

    for akun, email in AKUN_MAP.items():
        try:
            delegated_creds = creds.with_subject(email)
            service = build('calendar', 'v3', credentials=delegated_creds)
            events_result = service.events().list(calendarId='primary', timeMin=time_min, timeMax=time_max, singleEvents=True, orderBy='startTime').execute()
            
            for ev in events_result.get('items', []):
                topik = ev.get('summary', 'Tanpa Judul')
                meet_link = ev.get('hangoutLink', '')
                mc = ''
                if meet_link:
                    m = re.search(r'meet\.google\.com/([a-z\-]+)', meet_link)
                    if m: mc = m.group(1)
                
                if mc: 
                    start = ev.get('start', {}).get('dateTime', '')
                    tgl_formatted = start[:10] if start else ''
                    hasil.append({"akun": akun, "topik": topik, "tanggal": tgl_formatted, "meeting_code": mc, "event_id": ev.get('id')})
        except Exception as e:
            print(f"Error riwayat {akun}: {e}")

    hasil.sort(key=lambda x: x['tanggal'], reverse=True)
    return jsonify({"success": True, "data": hasil})

# ========== 6. FUNGSI CARI REKAMAN (BANYAK URL) ==========
@app.route('/api/cari-rekaman', methods=['POST'])
def cari_rekaman():
    data = request.json
    meeting_code = data.get('meeting_code', '').strip()
    tanggal = data.get('tanggal', '')
    
    if not meeting_code: return jsonify({"success": False, "message": "Meeting Code kosong"}), 400

    for akun_name, url in APPS_SCRIPT_URLS.items():
        try:
            print(f"🔄 Mencari rekaman di {akun_name}...")
            params = {"action": "cariRekaman", "meeting_code": meeting_code}
            if tanggal: params["tanggal"] = tanggal
            
            resp = requests.get(url, params=params, timeout=15)
            resp_data = resp.json()
            
            if resp_data.get("success") and resp_data.get("found"):
                print(f"✅ Rekaman ditemukan di {akun_name}!")
                return jsonify(resp_data)
                
        except Exception as e:
            print(f"⚠️ Gagal cek {akun_name}: {e}")

    return jsonify({"success": True, "found": False, "message": "Rekaman video tidak ditemukan di akun manapun."})

if __name__ == '__main__':
    print("🚀 Server Backend berjalan di http://127.0.0.1:5000")
    app.run(debug=True, port=5000)