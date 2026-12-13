let currentUser = null;
let allData = [];
let aksiSaatIni = null;
let statusBarangSementara = {};
let dataLaporanCache = []; // Menyimpan data dari API
let dataMasterDosen = [];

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
  if (tabId === 'tabBarang') loadStokBarang();
  if (tabId === 'tabMaster') loadMasterDataAdmin();
    if (tabId === 'tabLaporan') {
    const today = new Date();
    const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
    
    // Format tanggal ke YYYY-MM-DD (Waktu Lokal)
    const tzoffset = (new Date()).getTimezoneOffset() * 60000;
    const todayStr = (new Date(Date.now() - tzoffset)).toISOString().split('T')[0];
    const firstDayStr = (new Date(firstDay.getTime() - tzoffset)).toISOString().split('T')[0];
    
    document.getElementById("laporanStartDate").value = firstDayStr;
    document.getElementById("laporanEndDate").value = todayStr;
    validasiFormLaporan();
  }
}

async function loadSemua() {
  // Tampilkan skeleton 3 kotak
  const container = document.getElementById("listProses");
  if(container) container.innerHTML = `
    <div class="skeleton" style="height: 80px;"></div>
    <div class="skeleton" style="height: 80px;"></div>
    <div class="skeleton" style="height: 80px;"></div>
  `;

  try {
    const res = await fetch(`${LAB_API_URL}?action=getAllTransaksi&id_token=${getToken()}`);
    const result = await res.json();
    if (result.success) {
      allData = result.data;
      renderProses();
    } else { 
      throw new Error(result.message); 
    }
  } catch (err) { 
    if(container) container.innerHTML = `<p style="text-align:center; color:red;">Gagal memuat data: ${err.message}</p>`;
    showToast("Gagal memuat data: " + err.message, "error"); 
  }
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
          <strong>Lab:</strong> ${t.lab || 'Tanpa Lab'} | ${formatTanggal(t.tanggalKegiatan)}... (${formatJam(t.jamMulai)} - ${formatJam(t.jamSelesai)})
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
       const namaBarang = d.nama || d.kode;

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
      <span style="flex:1;">${namaBarang} (${d.jenis}) — ${d.jumlah} ${d.satuan || 'unit'} ${labelStatus}</span>
        ${tombolAksi}
      </div>
    `}).join("");

    document.getElementById("modalInfo").innerHTML = `
      <p><strong>Status:</strong> <span class="badge-status status-${statusTampil}">${statusTampil.replace(/_/g,' ')}</span></p>
      <p><strong>Pemesan:</strong> ${transaksi.namaPJ} ${transaksi.noHP ? `— <a href="https://wa.me/${String(transaksi.noHP).replace(/^0/, '62').replace(/\D/g, '')}?text=Halo%20${encodeURIComponent(transaksi.namaPJ)},%20saya%20Laboran%20Lab%20Keperawatan." target="_blank" style="color: #25D366; font-weight: bold; text-decoration: none;">💬 Chat WA</a>` : ''}</p>
      ${transaksi.dosenHadir ? `<p><strong>Dosen Praktik:</strong> ${transaksi.namaDosen} — <span style="color: ${transaksi.dosenHadir === 'Hadir' ? '#2E7D32' : '#C62828'}; font-weight: bold;">${transaksi.dosenHadir}</span></p>` : ''}
      <p><strong>Waktu:</strong> ${formatTanggal(transaksi.tanggalKegiatan)} (${formatJam(transaksi.jamMulai)} - ${formatJam(transaksi.jamSelesai)})</p>
      <p><strong>Lab:</strong> ${transaksi.lab || 'Tanpa Lab'}</p>
        ${transaksi.linkAbsensi ? `<p><strong>Link Absensi:</strong> <a href="${transaksi.linkAbsensi}" target="_blank" style="color:var(--hijau-tosca); text-decoration:underline; font-weight:bold;">📄 Buka Google Sheet Absensi</a></p>` : ''}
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

// ==========================================
// TAB KETERSEDIAAN BARANG (ADMIN)
// ==========================================
let stokBHP = [];
let stokINV = [];
let stokTabAktif = 'BHP';
let stokEditAktif = null;     // {kode, jenis, nama, stokLama, dipinjam?}
let stokTipeAktif = 'tambah';
const stokItemMap = {};       // penyimpan objek (hindari JSON.stringify di onclick)

async function loadStokBarang() {
  const container = document.getElementById("listStok");
  if (container) container.innerHTML = "<p style='text-align:center; color:#999;'>Memuat data...</p>";
  try {
    const res = await fetch(`${LAB_API_URL}?action=getStokBarang&id_token=${getToken()}`);
    const result = await res.json();
    if (!result.success) throw new Error(result.message);

    stokBHP = result.data.bhp || [];
    stokINV = result.data.inventaris || [];

    Object.keys(stokItemMap).forEach(k => delete stokItemMap[k]);
    stokBHP.forEach(b => { stokItemMap[`BHP_${b.kode}`] = b; });
    stokINV.forEach(b => { stokItemMap[`INV_${b.kode}`] = b; });

    renderStokSummary();
    renderStokList();
  } catch (err) {
    if (container) container.innerHTML = `<p style="color:red; text-align:center;">Gagal: ${err.message}</p>`;
  }
}

function renderStokSummary() {
  const el = document.getElementById("stokSummary");
  if (!el) return;
  const totalBHP  = stokBHP.length;
  const habisBHP  = stokBHP.filter(b => b.stok === 0).length;
  const rendahBHP = stokBHP.filter(b => b.stok > 0 && b.stok <= 5).length;
  const totalINV  = stokINV.length;
  const dipinjamINV = stokINV.reduce((s, b) => s + (b.stokDipinjam || 0), 0);

  const card = (label, val, color) => `
    <div class="control-card" style="padding:14px; text-align:center; border-left:4px solid ${color};">
      <p style="font-size:.72rem; color:var(--abu-teks); font-weight:600; text-transform:uppercase;">${label}</p>
      <p style="font-size:1.7rem; font-weight:bold; color:${color};">${val}</p>
    </div>`;

  el.innerHTML =
    card("Total BHP", totalBHP, "var(--hijau-tosca)") +
    card("BHP Habis", habisBHP, "#C62828") +
    card("BHP Rendah", rendahBHP, "#E65100") +
    card("Total Inventaris", totalINV, "#1565C0") +
    card("INV Dipinjam", dipinjamINV, "#6A1B9A");
}

function switchStokTab(tab) {
  stokTabAktif = tab;
  document.getElementById("btnTabBHP").classList.toggle("active", tab === 'BHP');
  document.getElementById("btnTabINV").classList.toggle("active", tab === 'INV');
  renderStokList();
}

function renderStokList() {
  const container = document.getElementById("listStok");
  if (!container) return;
  const keyword = (document.getElementById("searchStok")?.value || "").toLowerCase().trim();
  const items = stokTabAktif === 'BHP' ? stokBHP : stokINV;

  let filtered = items;
  if (keyword) {
    filtered = items.filter(b =>
      (b.nama || "").toLowerCase().includes(keyword) ||
      (b.kode || "").toLowerCase().includes(keyword)
    );
  }

  if (filtered.length === 0) {
    container.innerHTML = `<p style="text-align:center; color:#999; padding:20px;">${keyword ? "Tidak ada barang cocok." : "Belum ada data barang."}</p>`;
    return;
  }

  container.innerHTML = filtered.map(b => {
    const key = `${stokTabAktif}_${b.kode}`;
    if (stokTabAktif === 'BHP') {
      const cls   = b.stok === 0 ? "stok-habis" : (b.stok <= 5 ? "stok-rendah" : "stok-aman");
      const label = b.stok === 0 ? "HABIS" : (b.stok <= 5 ? "RENDAH" : "AMAN");
      return `
        <div class="stok-item">
          <div class="stok-item-info">
            <h4>${b.nama} <span class="stok-badge ${cls}">${label}</span></h4>
            <p><strong>Kode:</strong> ${b.kode} | <strong>Stok:</strong> ${b.stok} ${b.satuan || ""}</p>
          </div>
          <button class="btn-stok-aksi" onclick="bukaModalStok('${key}')">✏️ Update</button>
        </div>`;
    } else {
      const cls = b.stokTersedia === 0 ? "stok-habis" : (b.stokTersedia <= 2 ? "stok-rendah" : "stok-aman");
      return `
        <div class="stok-item">
          <div class="stok-item-info">
            <h4>${b.nama} <span class="stok-badge ${cls}">${b.lab}</span></h4>
            <p><strong>Kode:</strong> ${b.kode} | <strong>Tersedia:</strong> ${b.stokTersedia} ${b.satuan || 'pcs'} | <strong>Dipinjam:</strong> ${b.stokDipinjam} ${b.satuan || 'pcs'} | <strong>Total:</strong> ${b.stokTotal} ${b.satuan || 'pcs'}</p>
          </div>
          <button class="btn-stok-aksi" onclick="bukaModalStok('${key}')">✏️ Update</button>
        </div>`;
    }
  }).join("");
}

function bukaModalStok(key) {
  const item = stokItemMap[key];
  if (!item) { showToast("Data barang tidak ditemukan.", "error"); return; }

  const jenis = key.split("_")[0];
  stokEditAktif = {
    kode: item.kode, nama: item.nama, jenis,
    stokLama: jenis === 'BHP' ? item.stok : item.stokTotal,
    dipinjam: jenis === 'INV' ? item.stokDipinjam : 0
  };

  document.getElementById("modalStokTitle").innerText    = `Update Stok — ${item.nama}`;
  document.getElementById("modalStokSubtitle").innerText = `Kode: ${item.kode}`;

  document.getElementById("modalStokInfo").innerHTML = jenis === 'BHP'
    ? `<p><strong>Jenis:</strong> BHP</p>
       <p><strong>Stok Saat Ini:</strong> <span style="font-size:1.3rem; font-weight:bold; color:var(--hijau-gelap);">${item.stok} ${item.satuan || ""}</span></p>`
    : `<p><strong>Jenis:</strong> Inventaris (${item.lab})</p>
       <p><strong>Total:</strong> ${item.stokTotal} | <strong>Dipinjam:</strong> ${item.stokDipinjam} | <strong>Tersedia:</strong> <span style="font-weight:bold; color:var(--hijau-gelap);">${item.stokTersedia}</span></p>`;

  // --- KODE INPUT LAB (MUNCUL HANYA JIKA INVENTARIS) ---
  const grupLab = document.getElementById("grupLabBaru");
  if (jenis === 'INV') {
    grupLab.style.display = "block";
    document.getElementById("inputLabBaru").value = item.lab || "";
  } else {
    grupLab.style.display = "none";
    document.getElementById("inputLabBaru").value = "";
  }
    // Isi satuan
  document.getElementById("inputSatuan").value = item.satuan || "pcs";
  // -----------------------------------------------------

  setTipeAksi('tambah');
  document.getElementById("inputNilaiStok").value = "";
  document.getElementById("inputKetStok").value = "";
  document.getElementById("stokPreview").innerHTML = "Masukkan nilai untuk melihat preview.";
  document.getElementById("modalStok").style.display = "flex";

  setTimeout(() => document.getElementById("inputNilaiStok").focus(), 100);
}

function setTipeAksi(tipe) {
  stokTipeAktif = tipe;
  ['tambah', 'kurangi', 'set'].forEach(k => {
    const id = "tipe" + k.charAt(0).toUpperCase() + k.slice(1);
    const btn = document.getElementById(id);
    if (btn) btn.classList.toggle("active", k === tipe);
  });
  const label = document.getElementById("labelNilai");
  const input = document.getElementById("inputNilaiStok");
  if (!label || !input) return;

  if (tipe === 'set') {
    label.innerText = "Stok Baru (Total) *";
    input.placeholder = "Masukkan nilai stok baru";
  } else if (tipe === 'kurangi') {
    label.innerText = "Jumlah yang Dikurangi *";
    input.placeholder = "Contoh: 5";
  } else {
    label.innerText = "Jumlah yang Ditambahkan *";
    input.placeholder = "Contoh: 10";
  }
  updateStokPreview();
}

async function submitUpdateStok() {
  if (!stokEditAktif) return;
  const nilai = parseInt(document.getElementById("inputNilaiStok").value);
  const ket   = document.getElementById("inputKetStok").value.trim();

  if (isNaN(nilai) || nilai < 0) { showToast("Masukkan nilai yang valid (≥ 0).", "error"); return; }
  if (stokTipeAktif !== 'set' && nilai === 0) { showToast("Nilai harus lebih dari 0.", "error"); return; }
  if (stokEditAktif.jenis === 'INV' && stokTipeAktif === 'kurangi') {
    const baru = stokEditAktif.stokLama - nilai;
    if (baru < stokEditAktif.dipinjam) { showToast(`Tidak boleh < yang dipinjam (${stokEditAktif.dipinjam}).`, "error"); return; }
  }
  if (stokEditAktif.jenis === 'INV' && stokTipeAktif === 'set' && nilai < stokEditAktif.dipinjam) {
    showToast(`Stok baru tidak boleh < yang dipinjam (${stokEditAktif.dipinjam}).`, "error"); return;
  }

  if (stokTipeAktif !== 'tambah') {
    const lanjut = confirm(`Yakin ${stokTipeAktif === 'kurangi' ? 'mengurangi' : 'mengubah'} stok ${stokEditAktif.nama} dari ${stokEditAktif.stokLama} menjadi ${stokTipeAktif === 'kurangi' ? stokEditAktif.stokLama - nilai : nilai}?`);
    if (!lanjut) return;
  }

  const btn = document.getElementById("btnSimpanStok");
  const original = btn.innerText;
  btn.disabled = true; btn.innerText = "Menyimpan...";

  try {
    const fd = new URLSearchParams();
    fd.append("action",    "updateStokBarang");
    fd.append("id_token",  getToken());
    fd.append("userRole",  currentUser.role);
    fd.append("kode",      stokEditAktif.kode);
    fd.append("jenis",     stokEditAktif.jenis);
    fd.append("tipeAksi",  stokTipeAktif);
    fd.append("nilai",     nilai);
    fd.append("keterangan", ket);
    fd.append("satuan", document.getElementById("inputSatuan").value.trim());
    
    // TAMBAHAN UNTUK NAMA LAB
    if (stokEditAktif.jenis === 'INV') {
      fd.append("labBaru", document.getElementById("inputLabBaru").value.trim());
    }

    const res = await fetch(LAB_API_URL, { method: "POST", body: fd });
    const result = await res.json();

    if (result.success) {
      showToast("✅ " + result.data.message, "success");
      document.getElementById("modalStok").style.display = "none";
      loadStokBarang();
    } else {
      showToast("Gagal: " + result.message, "error");
    }
  } catch (err) {
    showToast("Gagal terhubung ke server.", "error");
  } finally {
    btn.disabled = false; btn.innerText = original;
  }
}

function updateStokPreview() {
  if (!stokEditAktif) return;
  const nilai = parseInt(document.getElementById("inputNilaiStok").value) || 0;
  let stokBaru;
  if (stokTipeAktif === 'tambah')       stokBaru = stokEditAktif.stokLama + nilai;
  else if (stokTipeAktif === 'kurangi') stokBaru = stokEditAktif.stokLama - nilai;
  else                                   stokBaru = nilai;
  if (stokBaru < 0) stokBaru = 0;

  const lama = stokEditAktif.stokLama;
  const warna = stokBaru < lama ? "#C62828" : (stokBaru > lama ? "#2E7D32" : "#666");
  const el = document.getElementById("stokPreview");

  let extra = "";
  if (stokEditAktif.jenis === 'INV') {
    const tersediaBaru = Math.max(0, stokBaru - stokEditAktif.dipinjam);
    extra = `<br><small style="color:#666;">Tersedia baru: <strong>${tersediaBaru}</strong> (dipinjam: ${stokEditAktif.dipinjam})</small>`;
    if (stokBaru < stokEditAktif.dipinjam) {
      extra += `<br><small style="color:#C62828; font-weight:bold;">⚠ Total &lt; dipinjam — tidak bisa disimpan.</small>`;
    }
  }

  el.innerHTML = `<strong>Preview:</strong>
    <span style="text-decoration:line-through; color:#999;">${lama}</span>
    →
    <span style="font-weight:bold; color:${warna}; font-size:1.15rem;">${stokBaru}</span>
    ${extra}`;
}

async function submitUpdateStok() {
  if (!stokEditAktif) return;
  const nilai = parseInt(document.getElementById("inputNilaiStok").value);
  const ket   = document.getElementById("inputKetStok").value.trim();

  if (isNaN(nilai) || nilai < 0) { showToast("Masukkan nilai yang valid (≥ 0).", "error"); return; }
  if (stokTipeAktif !== 'set' && nilai === 0) { showToast("Nilai harus lebih dari 0.", "error"); return; }
  if (stokEditAktif.jenis === 'INV' && stokTipeAktif === 'kurangi') {
    const baru = stokEditAktif.stokLama - nilai;
    if (baru < stokEditAktif.dipinjam) { showToast(`Tidak boleh < yang dipinjam (${stokEditAktif.dipinjam}).`, "error"); return; }
  }
  if (stokEditAktif.jenis === 'INV' && stokTipeAktif === 'set' && nilai < stokEditAktif.dipinjam) {
    showToast(`Stok baru tidak boleh < yang dipinjam (${stokEditAktif.dipinjam}).`, "error"); return;
  }

  if (stokTipeAktif !== 'tambah') {
    const lanjut = confirm(`Yakin ${stokTipeAktif === 'kurangi' ? 'mengurangi' : 'mengubah'} stok ${stokEditAktif.nama} dari ${stokEditAktif.stokLama} menjadi ${stokTipeAktif === 'kurangi' ? stokEditAktif.stokLama - nilai : nilai}?`);
    if (!lanjut) return;
  }

  const btn = document.getElementById("btnSimpanStok");
  const original = btn.innerText;
  btn.disabled = true; btn.innerText = "Menyimpan...";

  try {
    const fd = new URLSearchParams();
    fd.append("action",    "updateStokBarang");
    fd.append("id_token",  getToken());
    fd.append("userRole",  currentUser.role);
        if (stokEditAktif.jenis === 'INV') {
      fd.append("labBaru", document.getElementById("inputLabBaru").value.trim());
    }
    fd.append("kode",      stokEditAktif.kode);
    fd.append("jenis",     stokEditAktif.jenis);
    fd.append("tipeAksi",  stokTipeAktif);
    fd.append("nilai",     nilai);
    fd.append("keterangan", ket);
    fd.append("satuan", document.getElementById("inputSatuan").value.trim());

    const res = await fetch(LAB_API_URL, { method: "POST", body: fd });
    const result = await res.json();

    if (result.success) {
      showToast("✅ " + result.data.message, "success");
      document.getElementById("modalStok").style.display = "none";
      loadStokBarang();
    } else {
      showToast("Gagal: " + result.message, "error");
    }
  } catch (err) {
    showToast("Gagal terhubung ke server.", "error");
  } finally {
    btn.disabled = false; btn.innerText = original;
  }
}

// ==========================================
// FITUR LAPORAN (TABEL & PEMETAAN)
// ==========================================

async function tampilkanLaporan() {
  const startDate = document.getElementById("laporanStartDate").value;
  const endDate = document.getElementById("laporanEndDate").value;
  
  if (!startDate || !endDate) { showToast("Pilih tanggal mulai dan selesai.", "error"); return; }

  const btn = document.querySelector('#tabLaporan .btn-submit');
  const originalText = btn.innerText;
  btn.innerText = "Memuat..."; btn.disabled = true;

  try {
    // Ambil data Jadwal dan Data Barang sekaligus
    const [resJadwal, resBarang] = await Promise.all([
      fetch(`${LAB_API_URL}?action=getLaporanPraktikum&id_token=${getToken()}&startDate=${startDate}&endDate=${endDate}`),
      fetch(`${LAB_API_URL}?action=getLaporanPenggunaan&id_token=${getToken()}&startDate=${startDate}&endDate=${endDate}`)
    ]);
    
    const resultJadwal = await resJadwal.json();
    if (!resultJadwal.success) throw new Error(resultJadwal.message);
    dataLaporanCache = resultJadwal.data; // Untuk Pemetaan

    const resultBarang = await resBarang.json();
    if (!resultBarang.success) throw new Error(resultBarang.message);

    // 1. Render Jadwal
    const tbody = document.getElementById("bodyLaporan");
    const tglMulaiStr = new Date(startDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const tglSelesaiStr = new Date(endDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    document.getElementById("laporanBulan").innerText = `${tglMulaiStr} s/d ${tglSelesaiStr}`;
    document.getElementById("laporanTA").innerText = new Date(startDate).getFullYear() + "/" + (new Date(startDate).getFullYear() + 1);

    if (resultJadwal.data.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;">Tidak ada jadwal praktikum pada rentang tanggal ini.</td></tr>`;
    } else {
      tbody.innerHTML = resultJadwal.data.map((t, index) => {
        const dateObj = new Date(t.tanggalKegiatan);
        const hari = dateObj.toLocaleDateString('id-ID', { weekday: 'long' });
        const tgl = dateObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
        return `<tr><td style="text-align:center;">${index + 1}.</td><td>${hari}, ${tgl} (${t.jamMulai} - ${t.jamSelesai})</td><td>${t.prodi} Smtr ${t.semester}</td><td>${t.namaDosen}</td><td>${t.matakuliah}</td><td>${t.prosedur}</td><td>${t.lab}</td></tr>`;
      }).join("");
    }

    // 2. Render Barang
    renderBarangTable(resultBarang.data, startDate, endDate);

    // Tampilkan area yang sesuai
    switchLaporanMode(laporanModeAktif);

  } catch (err) {
    showToast("Gagal memuat laporan: " + err.message, "error");
  } finally {
    btn.innerText = originalText; btn.disabled = false;
  }
}



// ==========================================
// FITUR TAMBAH BARANG BARU
// ==========================================
function bukaModalTambahBarang() {
  document.getElementById("inNamaBarang").value = "";
  document.getElementById("inLabTambah").value = "";
  document.getElementById("inSatuanTambah").value = "";
  document.getElementById("inStokAwal").value = "0";
  document.getElementById("inJenisBarang").value = "BHP";
  
  toggleFormTambahBarang(); 
  document.getElementById("modalTambahBarang").style.display = "flex";
}

function toggleFormTambahBarang() {
  const jenis = document.getElementById("inJenisBarang").value;
  const grupLab = document.getElementById("grupLabTambah");
  if (jenis === "INV") {
    grupLab.style.display = "block";
  } else {
    grupLab.style.display = "none";
  }
}

async function submitTambahBarangBaru() {
  const jenis = document.getElementById("inJenisBarang").value;
  const nama = document.getElementById("inNamaBarang").value.trim();
  const satuan = document.getElementById("inSatuanTambah").value.trim();
  const stokAwal = parseInt(document.getElementById("inStokAwal").value) || 0;
  const lab = document.getElementById("inLabTambah").value.trim();

  if (!nama || !satuan) {
    showToast("Nama Barang dan Satuan wajib diisi.", "error");
    return;
  }
  if (jenis === "INV" && !lab) {
    showToast("Nama Lab wajib diisi untuk Inventaris.", "error");
    return;
  }

  const btn = document.getElementById("btnSimpanBarangBaru");
  const originalText = btn.innerText;
  btn.innerText = "Menyimpan..."; btn.disabled = true;

  try {
    const fd = new URLSearchParams();
    fd.append("action", "tambahBarangBaru");
    fd.append("id_token", getToken());
    fd.append("userRole", currentUser.role);
    fd.append("jenis", jenis);
    fd.append("nama", nama);
    fd.append("satuan", satuan);
    fd.append("stokAwal", stokAwal);
    fd.append("lab", lab);

    const res = await fetch(LAB_API_URL, { method: "POST", body: fd });
    const result = await res.json();

    if (result.success) {
      showToast("✅ " + result.data.message, "success");
      document.getElementById("modalTambahBarang").style.display = "none";
      loadStokBarang(); // Refresh daftar stok
    } else {
      showToast("Gagal: " + result.message, "error");
    }
  } catch (err) {
    showToast("Gagal terhubung ke server.", "error");
  } finally {
    btn.innerText = originalText; btn.disabled = false;
  }
}

function renderBarangTable(data, startDate, endDate) {
  const tbody = document.getElementById("bodyLaporanBarang");
  const tglMulaiStr = new Date(startDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const tglSelesaiStr = new Date(endDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  document.getElementById("laporanBulanBarang").innerText = `${tglMulaiStr} s/d ${tglSelesaiStr}`;

  let totalBHP = 0, totalINV = 0;
  
  if (data.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;">Tidak ada penggunaan barang pada periode ini.</td></tr>`;
  } else {
    // Mengelompokkan barang berdasarkan Tiket (1 Praktek)
    const grouped = {};
    data.forEach(d => {
      if (d.jenis === 'BHP') totalBHP += d.jumlah;
      else totalINV += d.jumlah;
      
      if (!grouped[d.idTrx]) grouped[d.idTrx] = { ...d, items: [] };
      grouped[d.idTrx].items.push(d);
    });

    const sortedKeys = Object.keys(grouped).sort((a, b) => new Date(grouped[a].tanggal) - new Date(grouped[b].tanggal));

    tbody.innerHTML = sortedKeys.map((key, idx) => {
      const g = grouped[key];
      const dateObj = new Date(g.tanggal);
      const tglStr = dateObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
      
      const itemsHtml = g.items.map(it => `<li>${it.nama} <b>(${it.jenis})</b> — ${it.jumlah}</li>`).join("");
      
      return `<tr>
        <td style="text-align:center;">${idx + 1}.</td>
        <td>${tglStr}</td>
        <td><strong>${g.lab}</strong><br><small>${g.matkul}</small></td>
        <td>${g.pj}<br><small>${g.dosen}</small></td>
        <td><ul style="margin-left: 16px; padding: 0; font-size:0.85rem;">${itemsHtml}</ul></td>
      </tr>`;
    }).join("");
  }
  
  document.getElementById("totalBHP").innerText = totalBHP;
  document.getElementById("totalINV").innerText = totalINV;
}


// ==========================================
// LOGIKA LAPORAN BARU
// ==========================================
function validasiFormLaporan() {
  const start = document.getElementById("laporanStartDate").value;
  const end = document.getElementById("laporanEndDate").value;
  const jenis = document.getElementById("selectJenisLaporan").value;
  
  const btnTampil = document.getElementById("btnTampilkanLaporan");
  if (!btnTampil) return; // Mencegah error jika elemen belum ada

  if (start && end && jenis) {
    btnTampil.disabled = false;
    btnTampil.style.opacity = "1";
  } else {
    btnTampil.disabled = true;
    btnTampil.style.opacity = "0.5";
  }
}

function pilihJenisLaporan(jenis) {
  jenisLaporanAktif = jenis;
  
  // Reset warna tombol
  ['Praktikum', 'BHP', 'INV'].forEach(j => {
    const btn = document.getElementById(`btnJns${j}`);
    btn.style.background = "white";
    btn.style.color = "var(--hijau-gelap)";
    btn.style.borderColor = "var(--abu-kotak)";
    btn.style.fontWeight = "600";
  });

  // Warnai tombol yang dipilih
  const activeBtn = document.getElementById(`btnJns${jenis === 'praktikum' ? 'Praktikum' : jenis === 'bhp' ? 'BHP' : 'INV'}`);
  activeBtn.style.background = "var(--hijau-tosca)";
  activeBtn.style.color = "white";
  activeBtn.style.borderColor = "var(--hijau-tosca)";

  // Aktifkan tombol Tampilkan
  const btnTampil = document.getElementById("btnTampilkanLaporan");
  btnTampil.disabled = false;
  btnTampil.style.opacity = "1";

  // Sembunyikan tombol cetak & area cetak jika ganti jenis
  document.getElementById("btnCetak").style.display = "none";
  document.getElementById("areaCetakPraktikum").style.display = "none";
  document.getElementById("areaCetakBHP").style.display = "none";
  document.getElementById("areaCetakINV").style.display = "none";
}

async function tampilkanLaporanBaru() {
  const startDate = document.getElementById("laporanStartDate").value;
  const endDate = document.getElementById("laporanEndDate").value;
  const jenis = document.getElementById("selectJenisLaporan").value;

  if (!startDate || !endDate || !jenis) {
    showToast("Lengkapi tanggal dan pilih jenis laporan.", "error");
    return;
  }

  const btn = document.getElementById("btnTampilkanLaporan");
  const originalText = btn.innerText;
  btn.innerText = "Memuat..."; btn.disabled = true;

  const tglMulaiStr = new Date(startDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  const tglSelesaiStr = new Date(endDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  document.getElementById("periodeCetak").innerText = `${tglMulaiStr} s/d ${tglSelesaiStr}`;
  document.getElementById("judulCetak").innerText = document.getElementById("selectJenisLaporan").options[document.getElementById("selectJenisLaporan").selectedIndex].text;

  try {
    // 1. JIKA YANG DIPILIH ADALAH MATRIKS
    if (jenis === 'matrix_lab') {
      const res = await fetch(`${LAB_API_URL}?action=getLaporanPraktikum&id_token=${getToken()}&startDate=${startDate}&endDate=${endDate}`);
      const result = await res.json();
      if (!result.success) throw new Error(result.message);
      
      renderMatriksLab(result.data, startDate, endDate);
      return; // Hentikan proses di sini agar tidak lanjut ke tabel biasa
    }

    // 2. JIKA MASTER BARANG
    let dataCetak = [];
    let headerTabel = [];
    
    if (jenis === 'master_bhp' || jenis === 'master_inv') {
      const action = jenis === 'master_bhp' ? 'getBHP' : 'getInventaris';
      const res = await fetch(`${LAB_API_URL}?action=${action}&id_token=${getToken()}`);
      const result = await res.json();
      if (!result.success) throw new Error(result.message);
      
      dataCetak = result.data;
      if (jenis === 'master_bhp') {
        headerTabel = ["No", "Kode", "Nama Barang", "Stok Tersedia", "Satuan"];
      } else {
        headerTabel = ["No", "Kode", "Nama Barang", "Lab", "Stok Tersedia", "Satuan"];
      }
    } 
    // 3. JIKA LAPORAN LAINNYA (Klasifikasi / Rekap)
    else {
      const res = await fetch(`${LAB_API_URL}?action=getLaporanPenggunaan&id_token=${getToken()}&startDate=${startDate}&endDate=${endDate}`);
      const result = await res.json();
      if (!result.success) throw new Error(result.message);
      
      const hasil = prosesAgregasi(result.data, jenis);
      headerTabel = hasil.header;
      dataCetak = hasil.data;
    }

    renderTabelUniversal(headerTabel, dataCetak, jenis);

  } catch (err) {
    showToast("Gagal memuat laporan: " + err.message, "error");
  } finally {
    btn.innerText = originalText; 
    validasiFormLaporan(); 
  }
}

// ==========================================
// LOGIKA DATA MASTER PRAKTIK (ADMIN)
// ==========================================
let dataMasterAdmin = [];

async function loadMasterDataAdmin() {
  document.getElementById("listMasterMatkul").innerHTML = "<p style='font-size:0.8rem; color:#999;'>Memuat...</p>";
  document.getElementById("listMasterProsedur").innerHTML = "<p style='font-size:0.8rem; color:#999;'>Memuat...</p>";
  document.getElementById("listMasterJenis").innerHTML = "<p style='font-size:0.8rem; color:#999;'>Memuat...</p>";
  document.getElementById("listMasterDosen").innerHTML = "<p style='font-size:0.8rem; color:#999;'>Memuat...</p>";

  try {
    const [resPraktik, resDosen] = await Promise.all([
      fetch(`${LAB_API_URL}?action=getMasterPraktik&id_token=${getToken()}`),
      fetch(`${LAB_API_URL}?action=getMasterDosen&id_token=${getToken()}`)
    ]);
    
    const resultPraktik = await resPraktik.json();
    const resultDosen = await resDosen.json();

    if (resultPraktik.success) dataMasterAdmin = resultPraktik.data;
    if (resultDosen.success) dataMasterDosen = resultDosen.data;
    
    renderListMaster();
  } catch (err) { showToast("Gagal memuat data master.", "error"); }
}

function toggleMasterProdi() {
  const kat = document.getElementById("masterKategori").value;
  document.getElementById("grupProdiDosen").style.display = (kat === "Dosen") ? "block" : "none";
}

function renderListMaster() {
  const renderList = (kategori, containerId) => {
    const container = document.getElementById(containerId);
    const filtered = dataMasterAdmin.filter(d => d.kategori === kategori);
    if (filtered.length === 0) { container.innerHTML = "<p style='font-size:0.8rem; color:#999; text-align:center;'>Belum ada data.</p>"; return; }
    container.innerHTML = filtered.map(d => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding: 8px; border-bottom: 1px solid #eee; font-size: 0.85rem;">
        <span>${d.nama}</span>
        <button onclick="hapusDataMaster('${kategori}', '${d.nama.replace(/'/g, "\\'")}')" style="background:#FFEBEE; color:#C62828; border:none; border-radius:4px; padding:4px 8px; cursor:pointer;">✕</button>
      </div>
    `).join("");
  };

  renderList("Mata Kuliah", "listMasterMatkul");
  renderList("Prosedur", "listMasterProsedur");
  renderList("Jenis Kegiatan", "listMasterJenis");

  // Render Dosen
  const containerDosen = document.getElementById("listMasterDosen");
  if (dataMasterDosen.length === 0) {
    containerDosen.innerHTML = "<p style='font-size:0.8rem; color:#999; text-align:center;'>Belum ada data.</p>";
  } else {
    containerDosen.innerHTML = dataMasterDosen.map(d => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding: 8px; border-bottom: 1px solid #eee; font-size: 0.85rem;">
        <div><span style="font-weight:bold; color:var(--hijau-tosca);">${d.prodi}</span><br>${d.nama}</div>
        <button onclick="hapusDataMaster('Dosen', '${d.nama.replace(/'/g, "\\'")}', '${d.prodi}')" style="background:#FFEBEE; color:#C62828; border:none; border-radius:4px; padding:4px 8px; cursor:pointer;">✕</button>
      </div>
    `).join("");
  }
}

async function simpanDataMaster() {
  const kategori = document.getElementById("masterKategori").value;
  const nama = document.getElementById("masterNama").value.trim();
  const prodi = document.getElementById("masterProdi").value; 

  if (!nama) { showToast("Isi nama data terlebih dahulu.", "error"); return; }

  const btn = document.getElementById("btnSimpanMaster");
  const originalText = btn.innerText;
  btn.innerText = "Menyimpan..."; btn.disabled = true;

  try {
    const fd = new URLSearchParams();
    fd.append("id_token", getToken());
    fd.append("userRole", currentUser.role);
    fd.append("nama", nama);

    if (kategori === "Dosen") {
      fd.append("action", "tambahMasterDosen");
      fd.append("prodi", prodi);
    } else {
      fd.append("action", "tambahMasterPraktik");
      fd.append("kategori", kategori);
    }

    const res = await fetch(LAB_API_URL, { method: "POST", body: fd });
    const result = await res.json();

    if (result.success) {
      showToast("✅ " + result.data.message, "success");
      document.getElementById("masterNama").value = "";
      loadMasterDataAdmin(); 
    } else { showToast("Gagal: " + result.message, "error"); }
  } catch (err) { showToast("Gagal terhubung ke server.", "error"); } 
  finally { btn.innerText = originalText; btn.disabled = false; }
}

async function hapusDataMaster(kategori, nama, prodi = "") {
  if (!confirm(`Hapus "${nama}" dari daftar ${kategori}?`)) return;

  try {
    const fd = new URLSearchParams();
    fd.append("id_token", getToken());
    fd.append("userRole", currentUser.role);
    fd.append("nama", nama);

    if (kategori === "Dosen") {
      fd.append("action", "hapusMasterDosen");
      fd.append("prodi", prodi);
    } else {
      fd.append("action", "hapusMasterPraktik");
      fd.append("kategori", kategori);
    }

    const res = await fetch(LAB_API_URL, { method: "POST", body: fd });
    const result = await res.json();

    if (result.success) {
      showToast("✅ " + result.data.message, "success");
      loadMasterDataAdmin(); 
    } else { showToast("Gagal: " + result.message, "error"); }
  } catch (err) { showToast("Gagal terhubung ke server.", "error"); }
}

function prosesAgregasi(rawData, jenisLaporan) {
  let header = [];
  let hasil = [];

  // Filter Data Berdasarkan Jenis (BHP / INV / ALL)
  let filtered = rawData;
  if (jenisLaporan.startsWith('bhp_') || jenisLaporan === 'total_bhp') filtered = rawData.filter(d => d.jenis === 'BHP');
  if (jenisLaporan.startsWith('inv_') || jenisLaporan === 'total_inv') filtered = rawData.filter(d => d.jenis === 'INV');

  if (jenisLaporan === 'total_bhp' || jenisLaporan === 'total_inv') {
    header = ["No", "Kode", "Nama Barang", "Total Digunakan", "Satuan"];
    const grouped = {};
    filtered.forEach(d => {
      if (!grouped[d.kode]) grouped[d.kode] = { kode: d.kode, nama: d.nama, satuan: d.satuan, total: 0 };
      grouped[d.kode].total += d.jumlah;
    });
    hasil = Object.values(grouped).sort((a,b) => b.total - a.total);
  } 
  else if (jenisLaporan === 'by_prodi') {
    header = ["No", "Program Studi", "Total BHP", "Total INV"];
    const grouped = {};
    filtered.forEach(d => {
      if (!grouped[d.prodi]) grouped[d.prodi] = { nama: d.prodi, bhp: 0, inv: 0 };
      if (d.jenis === 'BHP') grouped[d.prodi].bhp += d.jumlah; else grouped[d.prodi].inv += d.jumlah;
    });
    hasil = Object.values(grouped);
  }
  else if (jenisLaporan === 'by_dosen') {
    header = ["No", "Nama Dosen", "Total BHP", "Total INV"];
    const grouped = {};
    filtered.forEach(d => {
      if (!grouped[d.dosen]) grouped[d.dosen] = { nama: d.dosen, bhp: 0, inv: 0 };
      if (d.jenis === 'BHP') grouped[d.dosen].bhp += d.jumlah; else grouped[d.dosen].inv += d.jumlah;
    });
    hasil = Object.values(grouped);
  }
  else if (jenisLaporan === 'by_lab') {
    header = ["No", "Ruangan Lab", "Total BHP", "Total INV"];
    const grouped = {};
    filtered.forEach(d => {
      if (!grouped[d.lab]) grouped[d.lab] = { nama: d.lab, bhp: 0, inv: 0 };
      if (d.jenis === 'BHP') grouped[d.lab].bhp += d.jumlah; else grouped[d.lab].inv += d.jumlah;
    });
    hasil = Object.values(grouped);
  }
  else {
    // Logika Grouping berdasarkan MK, Prosedur, Jenis Kegiatan
    let groupBy = [];
    if (jenisLaporan.endsWith('_mk')) groupBy = ['matkul'];
    else if (jenisLaporan.endsWith('_prosedur')) groupBy = ['prosedur'];
    else if (jenisLaporan.endsWith('_jenis')) groupBy = ['jenisKegiatan'];
    else if (jenisLaporan.endsWith('_mk_pros')) groupBy = ['matkul', 'prosedur'];
    else if (jenisLaporan.endsWith('_lengkap')) groupBy = ['matkul', 'prosedur', 'jenisKegiatan'];

    header = ["No", ...groupBy.map(g => g === 'matkul' ? 'Mata Kuliah' : g === 'prosedur' ? 'Prosedur' : 'Jenis Kegiatan'), "Total BHP", "Total INV"];
    
    const grouped = {};
    filtered.forEach(d => {
      const key = groupBy.map(g => d[g] || '-').join(' | ');
      if (!grouped[key]) {
        grouped[key] = { keys: groupBy.map(g => d[g] || '-'), bhp: 0, inv: 0 };
      }
      if (d.jenis === 'BHP') grouped[key].bhp += d.jumlah;
      else grouped[key].inv += d.jumlah;
    });
    hasil = Object.values(grouped);
  }

  return { header, data: hasil };
}

function renderTabelUniversal(header, data, jenis) {
  const wrapper = document.getElementById("tabelCetakWrapper");
  let html = `<table class="tabel-laporan"><thead><tr>`;
  header.forEach(h => html += `<th>${h}</th>`);
  html += `</tr></thead><tbody>`;

  if (data.length === 0) {
    html += `<tr><td colspan="${header.length}" style="text-align:center;">Tidak ada data pada periode ini.</td></tr>`;
  } else {
    data.forEach((row, i) => {
      html += `<tr><td style="text-align:center;">${i+1}.</td>`;
      
      if (jenis === 'master_bhp') {
        html += `<td>${row.kode}</td><td>${row.nama}</td><td style="text-align:center;">${row.stok}</td><td style="text-align:center;">${row.satuan}</td>`;
      } else if (jenis === 'master_inv') {
        html += `<td>${row.kode}</td><td>${row.nama}</td><td>${row.lab}</td><td style="text-align:center;">${row.stokTersedia}</td><td style="text-align:center;">${row.satuan}</td>`;
      } else if (jenis === 'total_bhp' || jenis === 'total_inv') {
        html += `<td>${row.kode}</td><td>${row.nama}</td><td style="text-align:center; font-weight:bold;">${row.total}</td><td style="text-align:center;">${row.satuan}</td>`;
      } else if (jenis.startsWith('by_')) {
        html += `<td>${row.nama}</td><td style="text-align:center;">${row.bhp}</td><td style="text-align:center;">${row.inv}</td>`;
      } else {
        row.keys.forEach(k => html += `<td>${k}</td>`);
        html += `<td style="text-align:center; font-weight:bold;">${row.bhp}</td><td style="text-align:center; font-weight:bold;">${row.inv}</td>`;
      }
      html += `</tr>`;
    });
  }
  html += `</tbody></table>`;
  wrapper.innerHTML = html;

  document.getElementById("areaCetakUniversal").style.display = "block";
  document.getElementById("btnCetak").style.display = "block";
}

function renderMatriksLab(data, startDate, endDate) {
  const wrapper = document.getElementById("tabelCetakWrapper");
  const LAB_LIST = [
    "Lab Gadar dan Kritis", "Lab KMB", "Lab Anak", "Lab Maternitas",
    "Lab Dasar Keperawatan ( DASKEP )", "Lab Keperawatan Dasar ( KEPDAS )",
    "Lab Jiwa", "Lab Keluarga", "Lab Gerontik", "Lab Komunitas", "Lab Matra Bencana"
  ];

  let curr = new Date(startDate);
  const end = new Date(endDate);
  let datesToRender = [];

  while (curr <= end) {
    const dayOfWeek = curr.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      const y = curr.getFullYear();
      const m = String(curr.getMonth() + 1).padStart(2, '0');
      const d = String(curr.getDate()).padStart(2, '0');
      datesToRender.push(`${y}-${m}-${d}`);
    }
    curr.setDate(curr.getDate() + 1);
  }

  if (datesToRender.length === 0) {
    wrapper.innerHTML = "<p style='text-align:center;'>Tidak ada hari kerja pada periode ini.</p>";
    return;
  }

  // MEMAKSA FREEZE DENGAN INLINE CSS (ANTI GAGAL)
  let html = `<div style="width: 100%; max-height: 65vh; overflow: auto; border: 1px solid #ccc; position: relative;">`;
  
  // Paksa tabel menjadi overflow visible agar sticky bisa bekerja
  html += `<table style="border-collapse: separate; border-spacing: 0; width: max-content; min-width: 100%; overflow: visible !important; margin: 0; font-size: 0.8rem;">`;
  
  // HEADER (TANGGAL) - FREEZE ATAS
  html += `<thead><tr>`;
  html += `<th style="position: -webkit-sticky; position: sticky; top: 0; left: 0; z-index: 20; background: #f4f6f8; border: 1px solid #bbb; padding: 12px 8px; text-align: left; min-width: 150px; box-shadow: 2px 2px 5px rgba(0,0,0,0.1);">Ruangan \\ Tanggal</th>`;
  
  datesToRender.forEach(dStr => {
    const d = new Date(dStr + "T00:00:00");
    const tglAngka = d.toLocaleDateString('id-ID', { day: '2-digit' });
    const hari = d.toLocaleDateString('id-ID', { weekday: 'short' });
    html += `<th style="position: -webkit-sticky; position: sticky; top: 0; z-index: 10; background: #f4f6f8; border: 1px solid #bbb; padding: 12px 8px; text-align: center; min-width: 80px; box-shadow: 0 2px 5px rgba(0,0,0,0.1);">${tglAngka}<br><small style="font-weight:normal; font-size:0.7rem;">${hari}</small></th>`;
  });
  html += `</tr></thead><tbody>`;

  const isLabMatch = (dbLab, matrixLab) => {
    if (dbLab === matrixLab) return true;
    if (dbLab.includes("Gawat Darurat") && matrixLab === "Lab Gadar dan Kritis") return true;
    if (dbLab.includes("KMB") && matrixLab === "Lab KMB") return true;
    if (dbLab.includes("Anak") && matrixLab === "Lab Anak") return true;
    if (dbLab.includes("Maternitas") && matrixLab === "Lab Maternitas") return true;
    if (dbLab.includes("Jiwa") && matrixLab === "Lab Jiwa") return true;
    if (dbLab.includes("Komunitas") && matrixLab === "Lab Komunitas") return true;
    if (dbLab.includes("Keluarga") && matrixLab === "Lab Keluarga") return true;
    if (dbLab.includes("Gerontik") && matrixLab === "Lab Gerontik") return true;
    if (dbLab.includes("DASKEP") && matrixLab === "Lab Dasar Keperawatan ( DASKEP )") return true;
    if (dbLab.includes("KEPDAS") && matrixLab === "Lab Keperawatan Dasar ( KEPDAS )") return true;
    if (dbLab.includes("Matra") && matrixLab === "Lab Matra Bencana") return true;
    return false;
  };

  // BODY (NAMA LAB) - FREEZE KIRI
  LAB_LIST.forEach(lab => {
    html += `<tr>`;
    // Kolom Kiri di-freeze
    html += `<td style="position: -webkit-sticky; position: sticky; left: 0; z-index: 5; background: #fff; border: 1px solid #bbb; padding: 12px 8px; font-weight: bold; text-align: left; box-shadow: 2px 0 5px rgba(0,0,0,0.1);">${lab}</td>`;
    
    datesToRender.forEach(dStr => {
      const bookings = data.filter(b => isLabMatch(b.lab, lab) && b.tanggalKegiatan === dStr);
      html += `<td style="border: 1px solid #bbb; padding: 8px; vertical-align: top; text-align: center;">`;
      
      if (bookings.length > 0) {
        bookings.forEach(b => {
          html += `
            <div style="background: var(--hijau-tosca); color: white; border-radius: 4px; padding: 6px; font-size: 0.75rem; font-weight: bold; margin-bottom: 4px; line-height: 1.3;" title="MK: ${b.matakuliah}\nPJ: ${b.namaPJ}\nDosen: ${b.namaDosen}">
              ${b.jamMulai}-${b.jamSelesai}<br>
              <span style="font-size:0.7rem; font-weight:normal;">${b.matakuliah}</span>
            </div>
          `;
        });
      }
      html += `</td>`;
    });
    html += `</tr>`;
  });

  html += `</tbody></table></div>`;
  wrapper.innerHTML = html;

  document.getElementById("areaCetakUniversal").style.display = "block";
  document.getElementById("btnCetak").style.display = "block";
}