let currentUser = null;
let allData = [];
let aksiSaatIni = null;
let statusBarangSementara = {};

window.addEventListener("DOMContentLoaded", () => {
  const session = getSession();
  if (!session || !session.user) { window.location.href = "../index.html"; return; }
  
  currentUser = session.user;
  const role = (currentUser.role || "").toLowerCase();
  
  if (role !== "laboran" && role !== "admin" && role !== "administrator") {
    alert("Akses ditolak. Halaman ini khusus Laboran.");
    window.location.href = "../beranda.html";
    return;
  }

  document.getElementById("userBadge").innerText = `${currentUser.name} (${currentUser.role})`;
  loadSemua();
});

function switchTab(tabId, btn) {
  document.querySelectorAll('.tab-content').forEach(el => el.style.display = 'none');
  document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
  document.getElementById(tabId).style.display = 'block';
  btn.classList.add('active');
  if (tabId === 'tabProses') loadSemua();
}

async function loadSemua() {
  try {
    const res = await fetch(`${LAB_API_URL}?action=getAllTransaksi&id_token=${getToken()}`);
    const result = await res.json();
    if (result.success) {
      allData = result.data;
      renderProses();
    } else { throw new Error(result.message); }
  } catch (err) { showToast("Gagal memuat data: " + err.message, "error"); }
}

function renderProses() {
  const container = document.getElementById("listProses");
  if (allData.length === 0) { container.innerHTML = "<p style='text-align:center; color:#999;'>Belum ada pengajuan.</p>"; return; }

  container.innerHTML = allData.map(t => `
    <div style="border: 1px solid var(--abu-kotak); border-radius: 8px; padding: 16px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; cursor: pointer; transition: background 0.2s;" onmouseover="this.style.background='#f9f9f9'" onmouseout="this.style.background='white'" onclick="bukaModalDetail('${t.idTrx}')">
      <div>
        <h4 style="color: var(--hijau-gelap);">${t.matakuliah} <span class="badge-status status-${t.status}">${t.status.replace(/_/g,' ')}</span></h4>
        <p style="font-size: 0.85rem; color: #666; margin-top: 4px;">
          <strong>PJ:</strong> ${t.namaPJ} | <strong>Dosen:</strong> ${t.namaDosen} <br>
          <strong>Lab:</strong> ${t.lab} | ${formatTanggal(t.tanggalKegiatan)} (${formatJam(t.jamMulai)} - ${formatJam(t.jamSelesai)})
        </p>
      </div>
      <div>
        <button class="btn-lab-aksi primary">Buka Tiket ➔</button>
      </div>
    </div>
  `).join("");
}

function formatTanggal(tglString) {
  if (!tglString) return "-";
  const dateStr = String(tglString).substring(0, 10); 
  const parts = dateStr.split("-");
  if (parts.length !== 3) return tglString; 
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  if (isNaN(d.getTime())) return tglString;
  return d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function formatJam(jamString) {
  if (!jamString) return "-";
  const str = String(jamString);
  if (str.match(/^\d{2}:\d{2}$/)) return str;
  if (str.includes("GMT")) {
    const match = str.match(/(\d{2}):(\d{2}):\d{2}/);
    if (match) return `${match[1]}:${match[2]}`;
  }
  return str; 
}

async function bukaModalDetail(idTrx) {
  aksiSaatIni = { idTrx };
  statusBarangSementara = {};
  
  document.getElementById("modalTitle").innerText = "Detail Pengajuan";
  document.getElementById("modalSubtitle").innerText = "ID: " + idTrx;
  document.getElementById("modalInfo").innerHTML = "Memuat detail...";
  
  const btnKonfirmasi = document.getElementById("btnAksiKonfirmasi");
  const btnSerahkan = document.getElementById("btnSerahkanBarang");
  const grupCatatan = document.getElementById("grupCatatan");
  
  btnKonfirmasi.style.display = "none";
  btnSerahkan.style.display = "none";
  grupCatatan.style.display = "none";
  document.getElementById("inputCatatan").value = ""; 
  
  document.getElementById("modalAksi").style.display = "flex";

  try {
    const res = await fetch(`${LAB_API_URL}?action=getDetailTransaksi&id_token=${getToken()}&idTrx=${idTrx}`);
    const result = await res.json();
    if (!result.success) throw new Error(result.message);

    const { transaksi, detail } = result.data;
    
    const adaYangPending = detail.some(d => d.catatan === "Tambah (Pending)");
    let statusTampil = transaksi.status;
    if (adaYangPending) statusTampil = "Menunggu_Approval_Tambahan";

    // Simpan status awal agar tidak merusak label Ditolak/Disetujui yang sudah ada
    detail.forEach(d => { 
      if (d.catatan === "Ditolak") statusBarangSementara[d.kode] = 'tidak';
      else if (d.catatan === "Disetujui" || d.catatan === "Tambah (Disetujui)") statusBarangSementara[d.kode] = 'tersedia';
      else statusBarangSementara[d.kode] = 'tersedia'; 
    });

    let itemsHtml = detail.map(d => {
      let labelStatus = "";
      let tombolAksi = "";
      const namaBarang = d.kode; 

            if (d.catatan === "Ditolak") {
        labelStatus = `<span style="background:#FFEBEE; color:#C62828; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">❌ DITOLAK</span>`;
      } else if (d.kondisiKembali === "Dikembalikan") {
        // INI YANG BARU: Riwayat jika Admin sudah menerima barangnya kembali
        labelStatus = `<span style="background:#E0F2F1; color:#00695C; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">📦 SUDAH DIKEMBALIKAN</span>`;
      } else if (d.catatan === "Tambah (Pending)") {
        labelStatus = `<span id="label-status-${d.kode}" style="background:#FFF3E0; color:#E65100; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">⏳ PENDING</span>`;
        tombolAksi = `
          <div id="btn-group-${d.kode}" style="display:flex; gap:6px;">
            <button onclick="setBarangStatus('${d.kode}', 'tersedia')" style="background:#2ecc71; color:white; border:none; padding:4px 10px; border-radius:4px; cursor:pointer; font-size:0.75rem; font-weight:bold; display:inline-flex; align-items:center;">✅ Tersedia</button>
            <button onclick="setBarangStatus('${d.kode}', 'tidak')" style="background:#e74c3c; color:white; border:none; padding:4px 10px; border-radius:4px; cursor:pointer; font-size:0.75rem; font-weight:bold; display:inline-flex; align-items:center;">❌ Tidak</button>
          </div>
        `;
      } else if (d.catatan === "Tambah (Disetujui)" || d.catatan === "Disetujui" || (d.catatan === "" && statusTampil !== 'Menunggu_Approval')) {
        labelStatus = `<span style="background:#E8F5E9; color:#2E7D32; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">✅ DISETUJUI</span>`;
      } else if (statusTampil === 'Menunggu_Approval') {
        labelStatus = `<span id="label-status-${d.kode}"></span>`;
        tombolAksi = `
          <div id="btn-group-${d.kode}" style="display:flex; gap:6px;">
            <button onclick="setBarangStatus('${d.kode}', 'tersedia')" style="background:#2ecc71; color:white; border:none; padding:4px 10px; border-radius:4px; cursor:pointer; font-size:0.75rem; font-weight:bold; display:inline-flex; align-items:center;">✅ Tersedia</button>
            <button onclick="setBarangStatus('${d.kode}', 'tidak')" style="background:#e74c3c; color:white; border:none; padding:4px 10px; border-radius:4px; cursor:pointer; font-size:0.75rem; font-weight:bold; display:inline-flex; align-items:center;">❌ Tidak</button>
          </div>
        `;
      } else if (d.catatan === "Dikembalikan") {
        labelStatus = `<span style="background:#E0F2F1; color:#00695C; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">📦 DIKEMBALIKAN</span>`;
      }

      return `
      <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #ddd; padding: 10px 0; gap: 10px;">
        <span style="flex:1;">${namaBarang} (${d.jenis}) — ${d.jumlah} unit ${labelStatus}</span>
        ${tombolAksi}
      </div>
    `}).join("");

    document.getElementById("modalInfo").innerHTML = `
      <p><strong>Status:</strong> <span class="badge-status status-${statusTampil}">${statusTampil.replace(/_/g,' ')}</span></p>
      <p><strong>Pemesan:</strong> ${transaksi.namaPJ} (${transaksi.noHP})</p>
      <p><strong>Waktu:</strong> ${formatTanggal(transaksi.tanggalKegiatan)} (${formatJam(transaksi.jamMulai)} - ${formatJam(transaksi.jamSelesai)})</p>
      <p><strong>Lab:</strong> ${transaksi.lab}</p>
      <hr style="margin: 10px 0; border: 0; border-top: 1px dashed #ddd;">
      <p><strong>Rincian Barang:</strong></p>
      <div>${itemsHtml}</div>
      ${transaksi.catatanAdmin ? `<p style="margin-top:10px; color: #c0392b;"><strong>Catatan Anda:</strong> ${transaksi.catatanAdmin}</p>` : ''}
    `;

    // TAMPILKAN TOMBOL & CATATAN SESUAI STATUS
    if (statusTampil === 'Menunggu_Approval' || statusTampil === 'Menunggu_Approval_Tambahan' || statusTampil === 'Menunggu_Konfirmasi_Kembali') {
      grupCatatan.style.display = "block";
      btnKonfirmasi.style.display = "block";
      btnKonfirmasi.innerText = "✅ Konfirmasi"; // Teks diseragamkan
      
      if (statusTampil === 'Menunggu_Approval') {
        btnKonfirmasi.onclick = () => eksekusiAksi('approveTransaksi', idTrx);
      } else if (statusTampil === 'Menunggu_Approval_Tambahan') {
        btnKonfirmasi.onclick = () => eksekusiAksi('approveTambahan', idTrx);
      } else {
        btnKonfirmasi.onclick = () => eksekusiAksi('terimaKembali', idTrx);
      }
    } 
    else if (statusTampil === 'Disetujui' || statusTampil === 'Sebagian_Disetujui') {
      // JIKA SUDAH DISETUJUI, MUNCULKAN TOMBOL SERAHKAN
      btnSerahkan.style.display = "block";
      btnSerahkan.onclick = () => eksekusiAksi('serahkanBarang', idTrx);
    }

  } catch (err) { 
    document.getElementById("modalInfo").innerHTML = `<p style="color:red;">Gagal: ${err.message}</p>`; 
  }
}

function setBarangStatus(kode, status) {
  statusBarangSementara[kode] = status;
  const group = document.getElementById(`btn-group-${kode}`);
  const labelSpan = document.getElementById(`label-status-${kode}`); 

  const styleBase = "padding:4px 10px; border-radius:4px; cursor:pointer; font-size:0.75rem; font-weight:bold; display:inline-flex; align-items:center; gap:4px;";
  
  if (status === 'tersedia') {
    if (labelSpan) labelSpan.innerHTML = `<span style="background:#E8F5E9; color:#2E7D32; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">✅ DISETUJUI</span>`;
    group.innerHTML = `
      <button style="background:#2ecc71; color:white; border:2px solid #27ae60; ${styleBase}">✅ Tersedia</button>
      <button onclick="setBarangStatus('${kode}', 'tidak')" style="background:#fff; color:#e74c3c; border:1px solid #e74c3c; ${styleBase}">❌ Tidak</button>
    `;
  } else {
    if (labelSpan) labelSpan.innerHTML = `<span style="background:#FFEBEE; color:#C62828; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">❌ DITOLAK</span>`;
    group.innerHTML = `
      <button onclick="setBarangStatus('${kode}', 'tersedia')" style="background:#fff; color:#2ecc71; border:1px solid #2ecc71; ${styleBase}">✅ Tersedia</button>
      <button style="background:#e74c3c; color:white; border:2px solid #c0392b; ${styleBase}">❌ Tidak</button>
    `;
  }
}

async function eksekusiAksi(action, idTrx) {
  const catatan = document.getElementById("inputCatatan").value;
  const btn = action === 'serahkanBarang' ? document.getElementById("btnSerahkanBarang") : document.getElementById("btnAksiKonfirmasi");
  const originalText = btn.innerText;
  
  btn.innerText = "Memproses..."; btn.disabled = true;

  try {
    const formData = new URLSearchParams();
    formData.append("action", action); 
    formData.append("id_token", getToken());
    formData.append("idTrx", idTrx); 
    formData.append("catatanAdmin", catatan);
    
    if (action === 'approveTransaksi' || action === 'approveTambahan') {
      formData.append("statusBarang", JSON.stringify(statusBarangSementara));
    }

    const res = await fetch(LAB_API_URL, { method: "POST", body: formData });
    const result = await res.json();

    if (result.success) {
      showToast("✅ " + result.data.message, "success");
      document.getElementById("modalAksi").style.display = "none";
      loadSemua();
    } else { showToast("Gagal: " + result.message, "error"); }
  } catch (err) { showToast("Gagal terhubung ke server.", "error"); } 
  finally { btn.innerText = originalText; btn.disabled = false; }
}