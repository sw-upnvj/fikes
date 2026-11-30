// shared/auth.js

const SESSION_KEY = "userSessionFIKES";
const CLIENT_ID = "25545982602-uf1e2dgiki7d337l65oe2t559b2oat3b.apps.googleusercontent.com";

// 1. SESSION
function saveSession(user, token) {
  if (!token) token = getToken();
  localStorage.setItem(SESSION_KEY, JSON.stringify({ user: user, token: token, savedAt: Date.now() }));
}

function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch { return null; }
}

function clearSession() { localStorage.removeItem(SESSION_KEY); }
function getToken() { return getSession()?.token; }

// ==========================================
// AUTO-LOGOUT JIKA TOKEN EXPIRED (ANTI-CRASH)
// ==========================================
// ==========================================
// AUTO-LOGOUT JIKA TOKEN EXPIRED (ANTI-CRASH & ANTI-DOUBLE)
// ==========================================
let isSessionExpired = false; // Pengunci agar alert tidak muncul berkali-kali

const originalFetch = window.fetch;

window.fetch = async function (...args) {
  let response;
  
  try {
    response = await originalFetch(...args);
  } catch (networkError) {
    console.error("Network Error: Gagal terhubung ke server.", networkError);
    throw networkError; 
  }

  try {
    const contentType = response.headers.get("content-type");
    if (contentType && contentType.includes("application/json")) {
      
      const clone = response.clone();
      const data = await clone.json();
      
      if (data && data.success === false) {
        const msg = (data.message || "").toLowerCase();
        
        if (msg.includes("token tidak valid") || msg.includes("kedaluwarsa") || msg.includes("login ulang")) {
          
          // Cek pengunci: Jika alert belum muncul, baru jalankan
          if (!isSessionExpired) {
            isSessionExpired = true; // Kunci di sini
            
            alert("Sesi Anda telah berakhir. Silakan login kembali.");
            clearSession();
            
            const isSubfolder = window.location.pathname.includes("/kelas/") || 
                                window.location.pathname.includes("/meet/") || 
                                window.location.pathname.includes("/labkeperawatan/");
            window.location.href = isSubfolder ? "../index.html" : "index.html";
          }
          
          return response; 
        }
      }
    }
  } catch (parseError) {
    // Abaikan error parsing
  }

  return response;
};

// 2. CEK LOGIN
function checkAuth() {
  const session = getSession();
  const isSubfolder = window.location.pathname.includes("/kelas/") || 
                    window.location.pathname.includes("/meet/") || 
                    window.location.pathname.includes("/labkeperawatan/");
  const loginPath = isSubfolder ? "../index.html" : "index.html";

  if (!session || !session.user) {
    window.location.href = loginPath;
    return null;
  }
  if (Date.now() - (session.savedAt || 0) > 1000 * 60 * 60 * 24 * 7) {
    clearSession();
    alert("Sesi Anda telah berakhir (7 hari). Silakan login ulang.");
    window.location.href = loginPath;
    return null;
  }
  return session.user;
}

// 3. LOGOUT
function logout() {
  if (!confirm("Yakin ingin logout dari sistem?")) return;
  clearSession();
  if (window.google && google.accounts && google.accounts.id) {
    try { google.accounts.id.disableAutoSelect(); } catch (err) {}
  }
  const isSubfolder = window.location.pathname.includes("/kelas/") || window.location.pathname.includes("/meet/") || window.location.pathname.includes("/labKeperawatan/");
}

// 4. CALLBACK LOGIN GOOGLE
window.handleCredentialResponse = async function(response) {
  const idToken = response.credential;
  const loginError = document.getElementById("loginError");
  const btnGoogle = document.querySelector('.g_id_signin');

  // ✅ SEMBUNYIKAN TOMBOL GOOGLE SAAT PROSES VERIFIKASI DIMULAI
  if (btnGoogle) btnGoogle.style.display = 'none';

  if (loginError) {
    loginError.innerText = "Memverifikasi akun Google...";
    loginError.style.color = "#1e3a5f";
    loginError.style.display = "block";
  }

  try {
    const payload = JSON.parse(atob(idToken.split('.')[1]));
    const email = payload.email;

    if (!["upnvj.ac.id", "mahasiswa.upnvj.ac.id"].some(d => email.endsWith("@" + d))) {
      if (loginError) {
        loginError.innerText = "Hanya email @upnvj.ac.id atau @mahasiswa.upnvj.ac.id yang diizinkan.";
        loginError.style.color = "#c0392b";
      }
      // Jika gagal, munculkan lagi tombolnya
      if (btnGoogle) btnGoogle.style.display = 'block';
      return;
    }

    const checkRes = await fetch(API_URL + "?action=checkUserToken&id_token=" + encodeURIComponent(idToken));
    const checkData = await checkRes.json();

    // ✅ KONDISI SAAT EMAIL BELUM TERDAFTAR
    if (checkData.success && !checkData.registered) { 
      if (loginError) loginError.style.display = 'none';
      
      const regPage = document.getElementById("registerPage");
      if (regPage) {
        regPage.style.display = "block"; 
        document.getElementById("regEmail").value = email; 
      }
      return; 
    }

    // ✅ KONDISI SAAT EMAIL SUDAH TERDAFTAR (LANJUT LOGIN)
    const formData = new URLSearchParams();
    formData.append("action", "login");
    formData.append("id_token", idToken);

    const res = await fetch(API_URL, { method: "POST", body: formData });
    const data = await res.json();

    if (data.allowed) {
      saveSession(data, idToken);
      window.location.href = "beranda.html";
    } else {
      if (loginError) {
        loginError.innerText = data.message;
        loginError.style.color = "#c0392b";
      }
      // Jika gagal login (misal ditolak backend), munculkan lagi tombolnya
      if (btnGoogle) btnGoogle.style.display = 'block';
    }
  } catch (err) {
    if (loginError) {
      loginError.innerText = "Gagal terhubung ke server.";
      loginError.style.color = "#c0392b";
    }
    // Jika error jaringan, munculkan lagi tombolnya
    if (btnGoogle) btnGoogle.style.display = 'block';
  }
};

// 5. AUTO-REDIRECT JIKA SUDAH LOGIN
function redirectIfLoggedIn() {
  const session = getSession();
  if (session && session.user) {
    window.location.href = "beranda.html";
  }
}

// 6. TOAST GLOBAL
function showToast(message, type = "info", duration = 3500) {
  let container = document.getElementById("toastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "toastContainer";
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  const toast = document.createElement("div");
  toast.className = "toast toast-" + type;
  toast.innerHTML = `<span>${message}</span>`;
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("show"));
  setTimeout(() => { toast.classList.remove("show"); setTimeout(() => toast.remove(), 300); }, duration);
}

// 7. FUNGSI REGISTRASI
async function submitRegister() {
  const email = document.getElementById("regEmail").value;
  const nama = document.getElementById("regNama").value.trim();
  const role = document.getElementById("regRole").value;
  const prodi = document.getElementById("regProdi").value;
  const errorEl = document.getElementById("registerError"); 
  
  if(errorEl) errorEl.style.display = "none"; 
  
  if (!nama || !role || !prodi) { 
    if(errorEl) {
      errorEl.innerText = "Semua field harus diisi."; 
      errorEl.style.display = "block"; 
    }
    return; 
  }
  
  const formData = new URLSearchParams();
  formData.append("action", "register"); 
  formData.append("email", email);
  formData.append("nama", nama); 
  formData.append("role", role); 
  formData.append("prodi", prodi);
  
  try {
    const res = await fetch(API_URL, { method: "POST", body: formData });
    const data = await res.json();
    if (data.success) {
      showToast(data.message + " Silakan login ulang.", "success", 5000);
      
      // Kembalikan ke tampilan login awal
      document.getElementById("registerPage").style.display = "none";
      const btnGoogle = document.querySelector('.g_id_signin');
      if (btnGoogle) btnGoogle.style.display = 'block';
    } else { 
      if(errorEl) {
        errorEl.innerText = data.message; 
        errorEl.style.display = "block"; 
      }
    }
  } catch (err) { 
    if(errorEl) {
      errorEl.innerText = "Gagal terhubung ke server."; 
      errorEl.style.display = "block"; 
    }
  }
}