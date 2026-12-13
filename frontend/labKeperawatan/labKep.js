let currentUser = null;
let masterBHP = [];
let masterINV = [];
let selectedLab = null;
let cart = {};
let masterDosen = [];
let masterPraktik = [];
let tambahCart = {};

window.addEventListener("DOMContentLoaded", () => {
  const session = getSession();
  if (!session || !session.user) { window.location.href = "../index.html"; return; }
  
  currentUser = session.user;
  const role = (currentUser.role || "").toLowerCase();
  const prodi = (currentUser.prodi || "").toLowerCase();
  
  const isAdmin = (role === "administrator" || role === "admin");
  const isProdiKeperawatan = ["s1 keperawatan", "profesi ners", "d3 keperawatan", "s2 keperawatan"].includes(prodi);
  const isRoleUser = ["mahasiswa", "dosen"].includes(role);

  if (!isAdmin && (!isRoleUser || !isProdiKeperawatan)) {
    alert("Akses ditolak. Lab Keperawatan hanya untuk Mahasiswa/Dosen Keperawatan atau Admin.");
    window.location.href = "../beranda.html";
    return;
  }

  document.getElementById("userBadge").innerText = `${currentUser.name} (${currentUser.role})`;
  document.getElementById("inNamaPJ").value = currentUser.name;

  // --- FITUR KHUSUS DOSEN: Kunci Prodi & Nama Dosen ---
  if (role === "dosen") {
    const selProdi = document.getElementById("inProdi");
    if (selProdi) {
      selProdi.value = currentUser.prodi;
      selProdi.disabled = true;
    }
    const inDosen = document.getElementById("inDosen");
    if (inDosen) {
      inDosen.value = currentUser.name;
      inDosen.readOnly = true;
      inDosen.style.backgroundColor = "#eee";
      inDosen.style.cursor = "not-allowed";
      inDosen.placeholder = "Terkunci (Anda adalah Dosen)";
    }
  }

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
  
  document.getElementById("inTanggal").value = todayStr;
  document.getElementById("inTanggal").min = todayStr;

  loadMasterBarang();
  loadMasterDosen();
  loadMasterPraktik();

  document.getElementById("inTanggal").addEventListener("change", cekKetersediaanLab);
  document.getElementById("inJamMulai").addEventListener("change", cekKetersediaanLab);
  document.getElementById("inJamSelesai").addEventListener("change", cekKetersediaanLab);

  cekKetersediaanLab();
});

function switchTab(tabId, btn) {
  document.querySelectorAll('.tab-content').forEach(el => el.style.display = 'none');
  document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
  document.getElementById(tabId).style.display = 'block';
  btn.classList.add('active');
  if (tabId === 'tabRiwayat') loadTransaksiSaya();
}

function toggleProdiLainnya() {
  const select = document.getElementById("inProdi");
  const inputManual = document.getElementById("inProdiManual");
  const inDosen = document.getElementById("inDosen");

  if (select.value === "Lainnya") {
    inputManual.style.display = "block";
    inputManual.required = true;
    inDosen.readOnly = false;
    inDosen.placeholder = "Ketik nama dosen...";
    inDosen.style.backgroundColor = "#fff";
    inDosen.style.cursor = "text";
  } else if (select.value === "") {
    inputManual.style.display = "none";
    inputManual.required = false;
    inputManual.value = "";
    inDosen.readOnly = true;
    inDosen.value = "";
    inDosen.placeholder = "Pilih Prodi terlebih dahulu...";
    inDosen.style.backgroundColor = "#eee";
    inDosen.style.cursor = "not-allowed";
  } else {
    inputManual.style.display = "none";
    inputManual.required = false;
    inputManual.value = "";
    inDosen.readOnly = false;
    inDosen.placeholder = "Ketik atau pilih nama dosen";
    inDosen.style.backgroundColor = "#fff";
    inDosen.style.cursor = "text";
    updateDatalistDosen();
  }
}

async function loadMasterBarang() {
  try {
    const token = getToken();
    const [resBHP, resINV] = await Promise.all([
      fetch(`${LAB_API_URL}?action=getBHP&id_token=${token}`),
      fetch(`${LAB_API_URL}?action=getInventaris&id_token=${token}`)
    ]);
    
    const dataBHP = await resBHP.json();
    const dataINV = await resINV.json();
    
    if (dataBHP.success) { masterBHP = dataBHP.data; renderBHP(); }
    if (dataINV.success) { masterINV = dataINV.data; renderINV(); }
  } catch (err) { 
    showToast("Gagal memuat data barang.", "error"); 
  }
}

function renderBHP() {
  const container = document.getElementById("listBHP");
  const keyword = (document.getElementById("searchBHP")?.value || "").toLowerCase();
  let filtered = masterBHP;
  if (keyword) filtered = masterBHP.filter(b => b.nama.toLowerCase().includes(keyword) || b.kode.toLowerCase().includes(keyword));
  
  if (filtered.length === 0) { container.innerHTML = "<p style='text-align:center; color:#999; font-size:0.85rem;'>Barang tidak ditemukan.</p>"; return; }
  
  container.innerHTML = filtered.map(b => `
    <div class="barang-item">
      <div class="barang-info"><h4>${b.nama}</h4><p>Stok: ${b.stok} ${b.satuan} | Kode: ${b.kode}</p></div>
      <div><input type="number" min="0" max="${b.stok}" value="${cart[b.kode] || 0}" onchange="updateCart('${b.kode}', this.value, ${b.stok})" class="barang-qty" ${b.stok === 0 ? 'disabled' : ''}></div>
    </div>
  `).join("");
}

function renderINV() {
  const container = document.getElementById("listInventaris");
  const keyword = (document.getElementById("searchINV")?.value || "").toLowerCase();
  let filtered = masterINV;
  if (keyword) filtered = masterINV.filter(b => b.nama.toLowerCase().includes(keyword) || b.kode.toLowerCase().includes(keyword));
  
  if (filtered.length === 0) { container.innerHTML = "<p style='text-align:center; color:#999; font-size:0.85rem;'>Barang tidak ditemukan.</p>"; return; }

  container.innerHTML = filtered.map(b => `
    <div class="barang-item">
      <div class="barang-info"><h4>${b.nama} <small>(${b.lab})</small></h4><p>Tersedia: ${b.stokTersedia} ${b.satuan || 'pcs'} | Kode: ${b.kode}</p></div>
      <div><input type="number" min="0" max="${b.stokTersedia}" value="${cart[b.kode] || 0}" onchange="updateCart('${b.kode}', this.value, ${b.stokTersedia})" class="barang-qty" ${b.stokTersedia === 0 ? 'disabled' : ''}></div>
    </div>
  `).join("");
}

function filterBarang(jenis) {
  if (jenis === 'BHP') renderBHP();
  if (jenis === 'INV') renderINV();
}

function updateCart(kode, qty, maxStok) {
  let q = parseInt(qty) || 0;
  if (q < 0) q = 0;
  if (q > maxStok) { q = maxStok; showToast(`Maksimal ${maxStok} unit.`, "warning"); }
  if (q === 0) delete cart[kode]; else cart[kode] = q;
  renderBHP(); renderINV();
}

async function cekKetersediaanLab() {
  const tanggal = document.getElementById("inTanggal").value;
  const jamMulai = document.getElementById("inJamMulai").value;
  const jamSelesai = document.getElementById("inJamSelesai").value;
  const grid = document.getElementById("labGrid");
  if (!tanggal || !jamMulai || !jamSelesai) return;
  
  selectedLab = null; // Reset pilihan lab saat ganti jadwal

  if (isWeekend(tanggal)) {
    grid.innerHTML = `<p style="grid-column: 1/-1; text-align: center; color: #C62828; font-weight: bold; background: #FFEBEE; padding: 16px; border-radius: 8px;">⚠️ Lab tutup pada hari Sabtu & Minggu. <br><span style="font-weight:normal; font-size:0.9rem;">(Namun Anda tetap bisa meminjam barang BHP/Inventaris tanpa Lab).</span></p>`;
    return;
  }

  grid.innerHTML = `<p style="grid-column: 1/-1; text-align: center; color: #999;">Memeriksa jadwal lab...</p>`;
  try {
    const token = getToken();
    const url = `${LAB_API_URL}?action=cekKetersediaanLab&id_token=${token}&tanggal=${tanggal}&jamMulai=${jamMulai}&jamSelesai=${jamSelesai}`;
    const res = await fetch(url);
    const result = await res.json();
    if (!result.success) throw new Error(result.message);

    const status = result.data.status;
    grid.innerHTML = ""; // <--- BUG DIPERBAIKI: Grid dibersihkan sebelum render

    Object.keys(status).forEach(labName => {
      const st = status[labName];
      const div = document.createElement("div");
      div.className = `lab-card ${st}`;
      div.innerHTML = `<div>${labName}</div><small style="font-size:0.75rem; font-weight:normal;">${st === 'tersedia' ? '✅ Tersedia' : '❌ Terpakai'}</small>`;
      if (st === 'tersedia') {
        div.onclick = () => {
          document.querySelectorAll('.lab-card').forEach(el => el.classList.remove('terpilih'));
          div.classList.remove('tersedia'); div.classList.add('terpilih');
          selectedLab = labName;
        };
      }
      grid.appendChild(div);
    });
  } catch (err) { grid.innerHTML = `<p style="grid-column: 1/-1; color: red;">Gagal cek jadwal: ${err.message}</p>`; }
}

async function submitPeminjaman() {
  const namaPJ = document.getElementById("inNamaPJ").value;
  const noHP = document.getElementById("inNoHP").value.trim();
  const dosen = document.getElementById("inDosen").value.trim();
  const tanggal = document.getElementById("inTanggal").value;
  
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
  if (tanggal < todayStr) { showToast("Tidak bisa memesan untuk tanggal yang sudah lewat.", "error"); return; }

  const jamMulai = document.getElementById("inJamMulai").value;
  const jamSelesai = document.getElementById("inJamSelesai").value;
  
  let prodi = document.getElementById("inProdi").value;
  if (prodi === "Lainnya") {
    prodi = document.getElementById("inProdiManual").value.trim();
    if (!prodi) { showToast("Isi nama prodi Anda.", "error"); return; }
  }

  const matkul = document.getElementById("inMatkul").value.trim();
  const prosedur = document.getElementById("inProsedur").value.trim();
  const jenis = document.getElementById("inJenisKegiatan").value;
  const semester = document.getElementById("inSemester").value;

  // Validasi Master Data
  const validMatkul = masterPraktik.some(d => d.kategori === "Mata Kuliah" && d.nama === matkul);
  const validProsedur = masterPraktik.some(d => d.kategori === "Prosedur" && d.nama === prosedur);
  const validJenis = masterPraktik.some(d => d.kategori === "Jenis Kegiatan" && d.nama === jenis);

  if (!validMatkul) { showToast("Mata Kuliah tidak ada di daftar.", "error"); return; }
  if (!validProsedur) { showToast("Prosedur tidak ada di daftar.", "error"); return; }
  if (!validJenis) { showToast("Jenis Kegiatan tidak ada di daftar.", "error"); return; }

  if (!noHP || !dosen || !matkul || !prosedur || !prodi) { showToast("Lengkapi semua field wajib (*).", "error"); return; }
  
  const items = Object.keys(cart).map(kode => {
    const jenisBarang = masterBHP.some(x => x.kode === kode) ? "BHP" : "INV";
    return { kode, jenis: jenisBarang, jumlah: cart[kode] };
  });

  // Validasi Lab & Barang
  if (!selectedLab && items.length === 0) { showToast("Pilih minimal 1 Lab atau 1 Barang.", "error"); return; }
  if (isWeekend(tanggal) && selectedLab) { showToast("Lab tutup pada hari Sabtu & Minggu. Silakan hapus pilihan Lab jika hanya meminjam barang.", "error", 6000); return; }
  if (!selectedLab && items.length > 0) { if (!confirm("Anda tidak memilih Lab. Apakah Anda hanya ingin meminjam barang (BHP/Inventaris) saja?")) return; }
  if (selectedLab && items.length === 0) { if (!confirm("Anda tidak memilih barang apapun. Apakah Anda hanya ingin meminjam Lab saja?")) return; }

  const btn = document.querySelector('#tabPesan .btn-primary');
  const originalText = btn.innerText;
  btn.disabled = true; btn.innerText = "Mengirim...";

  try {
    const formData = new URLSearchParams();
    formData.append("action", "createTransaksi");
    formData.append("userRole", currentUser.role);
    formData.append("userProdi", currentUser.prodi);
    formData.append("id_token", getToken());
    formData.append("namaPJ", namaPJ);
    formData.append("noHP", noHP);
    formData.append("namaDosen", dosen);
    formData.append("tanggalKegiatan", tanggal);
    formData.append("jamMulai", jamMulai);
    formData.append("jamSelesai", jamSelesai);
    formData.append("prodi", prodi);
    formData.append("matakuliah", matkul);
    formData.append("prosedur", prosedur);
    formData.append("jenisKegiatan", jenis);
    formData.append("semester", semester);
    formData.append("lab", selectedLab || "");
    formData.append("items", JSON.stringify(items));

    const res = await fetch(LAB_API_URL, { method: "POST", body: formData });
    const result = await res.json();

    if (result.success) {
      showToast("✅ Pengajuan berhasil! Menunggu persetujuan laboran.", "success", 5000);
      cart = {}; selectedLab = null;
      document.getElementById("inMatkul").value = "";
      document.getElementById("inProsedur").value = "";
      renderBHP(); renderINV(); cekKetersediaanLab();
      switchTab('tabRiwayat', document.querySelectorAll('.tab-btn')[1]);
    } else { showToast("Gagal: " + result.message, "error", 5000); }
  } catch (err) { showToast("Gagal terhubung ke server.", "error"); } 
  finally { btn.disabled = false; btn.innerText = originalText; }
}

async function loadTransaksiSaya() {
  const container = document.getElementById("listTransaksiSaya");
  container.innerHTML = "<p>Memuat data...</p>";
  try {
    const res = await fetch(`${LAB_API_URL}?action=getTransaksiSaya&id_token=${getToken()}`);
    const result = await res.json();
    if (!result.success) throw new Error(result.message);

    const list = result.data;
    if (list.length === 0) { container.innerHTML = "<p style='text-align:center; color:#999;'>Belum ada transaksi.</p>"; return; }

    container.innerHTML = list.map(t => `
      <div style="border: 1px solid var(--abu-kotak); border-radius: 8px; padding: 16px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; transition: background 0.2s;" onmouseover="this.style.background='#f9f9f9'" onmouseout="this.style.background='white'">
        <div>
          <h4 style="color: var(--hijau-gelap); text-transform: capitalize;">${t.matakuliah} <span class="badge-status status-${t.status}">${t.status.replace(/_/g,' ')}</span></h4>
          <p style="font-size: 0.85rem; color: #666; margin-top: 4px;">
            <strong>PJ:</strong> ${t.namaPJ} | <strong>Dosen:</strong> ${t.namaDosen} <br>
            <strong>Lab:</strong> ${t.lab} | ${formatTanggal(t.tanggalKegiatan)} (${formatJam(t.jamMulai)} - ${formatJam(t.jamSelesai)}) <br>
            <small style="color: #999; font-size: 0.75rem;">ID: ${t.idTrx}</small>
          </p>
        </div>
        <div style="display:flex; gap: 8px; flex-wrap: wrap;">
          <button onclick="lihatDetail('${t.idTrx}')" class="btn-lab-aksi outline">Lihat Detail</button>
          ${renderTombolAksi(t)}
        </div>
      </div>
    `).join("");
  } catch (err) { container.innerHTML = `<p style="color:red;">Gagal: ${err.message}</p>`; }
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

function renderTombolAksi(t) {
  if (t.status === 'Barang_Siap') return `<button onclick="aksiUser('terimaBarang', '${t.idTrx}')" class="btn-lab-aksi primary">📥 Terima Barang</button>`;
  if (t.status === 'Sedang_Dipinjam') {
    let tombol = "";
    if (t.ada_inv_belum_kembali) tombol += `<button onclick="bukaModalKembalikan('${t.idTrx}')" class="btn-lab-aksi danger">📤 Kembalikan</button>`;
    tombol += `<button onclick="tambahPenggunaan('${t.idTrx}')" class="btn-lab-aksi outline">➕ Tambah Barang</button>
               <button onclick="aksiUser('selesaikanPraktik', '${t.idTrx}')" class="btn-lab-aksi emas">✅ Praktik Selesai</button>`;
    return tombol;
  }
  if (t.status === 'Ditolak' || t.status === 'Sebagian_Disetujui') {
    return `<button onclick="tambahPenggunaan('${t.idTrx}')" class="btn-lab-aksi outline">➕ Tambah Barang</button>
            <button onclick="aksiUser('selesaikanPraktik', '${t.idTrx}')" class="btn-lab-aksi emas">✅ Praktik Selesai</button>`;
  }
  if (t.status === 'Menunggu_Approval_Tambahan') return `<span style="font-size: 0.8rem; color: #E65100; font-weight: bold; padding: 8px;">⏳ Menunggu persetujuan tambahan</span>`;
  return "";
}

async function aksiUser(action, idTrx) {
  let pesan = `Yakin ingin melakukan aksi ini?`;
  if (action === 'selesaikanPraktik') pesan = "Apakah Anda yakin seluruh praktikum telah selesai dan semua barang sudah dikembalikan?";
  if (!confirm(pesan)) return;

  const formData = new URLSearchParams();
  formData.append("action", action); formData.append("id_token", getToken()); formData.append("idTrx", idTrx);

  try {
    const res = await fetch(LAB_API_URL, { method: "POST", body: formData });
    const result = await res.json();
    if (result.success) { showToast("✅ " + result.data.message, "success"); loadTransaksiSaya(); } 
    else { showToast("Gagal: " + result.message, "error"); }
  } catch (err) { showToast("Gagal terhubung ke server.", "error"); }
}

async function lihatDetail(idTrx) {
  const modal = document.getElementById("modalDetail");
  const body = document.getElementById("modalBody");
  body.innerHTML = "<p>Memuat detail...</p>"; modal.style.display = "flex";

  try {
    const res = await fetch(`${LAB_API_URL}?action=getDetailTransaksi&id_token=${getToken()}&idTrx=${idTrx}`);
    const result = await res.json();
    if (!result.success) throw new Error(result.message);

    const { transaksi, detail } = result.data;
    
    let itemsHtml = detail.map(d => {
      let labelStatus = "";
      if (d.catatan === "Ditolak") labelStatus = `<span style="background:#FFEBEE; color:#C62828; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">❌ DITOLAK</span>`;
      else if (d.kondisiKembali === "Dikembalikan") labelStatus = `<span style="background:#E0F2F1; color:#00695C; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">📦 SUDAH DIKEMBALIKAN</span>`;
      else if (d.catatan === "Tambah (Pending)") labelStatus = `<span style="background:#FFF3E0; color:#E65100; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">⏳ PENDING</span>`;
      else if (d.catatan === "Tambah (Disetujui)" || d.catatan === "Disetujui") labelStatus = `<span style="background:#E8F5E9; color:#2E7D32; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">✅ DISETUJUI</span>`;
      else if (d.catatan === "" && transaksi.status !== 'Menunggu_Approval' && transaksi.status !== 'Ditolak' && transaksi.status !== 'Sebagian_Disetujui') labelStatus = `<span style="background:#E8F5E9; color:#2E7D32; font-size:0.7rem; padding:2px 6px; border-radius:4px; margin-left:6px; font-weight:bold;">✅ DISETUJUI</span>`;

      const nama = masterBHP.find(x => x.kode === d.kode)?.nama || masterINV.find(x => x.kode === d.kode)?.nama || d.kode;
      return `<li style="margin-bottom: 8px;">${nama} (${d.jenis}) — ${d.jumlah} ${d.satuan || 'unit'} ${labelStatus}</li>`;
    }).join("");

    body.innerHTML = `
      <p><strong>Status:</strong> <span class="badge-status status-${transaksi.status}">${transaksi.status.replace(/_/g,' ')}</span></p>
      <p><strong>Lab:</strong> ${transaksi.lab}</p>
      <p><strong>Waktu:</strong> ${formatTanggal(transaksi.tanggalKegiatan)} (${formatJam(transaksi.jamMulai)} - ${formatJam(transaksi.jamSelesai)})</p>
       ${transaksi.linkAbsensi ? `<p><strong>Link Absensi:</strong> <a href="${transaksi.linkAbsensi}" target="_blank" style="color:var(--hijau-tosca); text-decoration:underline; font-weight:bold;">📄 Buka Google Sheet Absensi</a></p>` : ''}
      <p><strong>Mata Kuliah:</strong> ${transaksi.matakuliah} (Semester ${transaksi.semester})</p>
      <p><strong>Dosen:</strong> ${transaksi.namaDosen}</p>
      <hr style="margin: 12px 0; border: 0; border-top: 1px dashed #ddd;">
      <p><strong>Barang yang Diajukan:</strong></p>
      <ul style="margin-left: 20px; font-size: 0.9rem;">${itemsHtml}</ul>
      ${transaksi.catatanAdmin ? `<p style="margin-top:10px; color: #c0392b;"><strong>Catatan Laboran:</strong> ${transaksi.catatanAdmin}</p>` : ''}
      
      <hr style="margin: 12px 0; border: 0; border-top: 1px dashed #ddd;">
      <div style="background: var(--krem); padding: 12px; border-radius: 8px;">
        <label style="display: flex; align-items: center; gap: 10px; cursor: pointer; font-weight: bold; color: var(--hijau-gelap); margin: 0;">
          <input type="checkbox" id="chkDosenHadir" ${transaksi.dosenHadir === 'Hadir' ? 'checked' : ''} style="width: 20px; height: 20px;" onchange="simpanKehadiranDosen('${idTrx}')">
          <span>Dosen (${transaksi.namaDosen}) Hadir dalam Praktik?</span>
        </label>
        <div id="statusHadir" style="font-size: 0.75rem; color: #666; margin-top: 4px; margin-left: 30px;">
          ${transaksi.dosenHadir ? 'Status: ' + transaksi.dosenHadir : 'Status: Belum diisi'}
        </div>
      </div>

      <p><strong>Hubungi Laboran:</strong></p>
      <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px;">
        <a href="https://wa.me/6281270009645?text=Halo%20Laboran%20Eko,%20saya%20ingin%20bertanya%20mengenai%20tiket%20${idTrx}" target="_blank" style="display: inline-flex; align-items: center; gap: 6px; padding: 10px 16px; background: #25D366; color: white; text-decoration: none; border-radius: 8px; font-size: 0.85rem; font-weight: 600;">💬 Eko</a>
        <a href="https://wa.me/6285710841106?text=Halo%20Laboran%20Guntur,%20saya%20ingin%20bertanya%20mengenai%20tiket%20${idTrx}" target="_blank" style="display: inline-flex; align-items: center; gap: 6px; padding: 10px 16px; background: #25D366; color: white; text-decoration: none; border-radius: 8px; font-size: 0.85rem; font-weight: 600;">💬 Guntur</a>
      </div>
    `;

        // Atur tampil/sembunyi tombol batal di bagian bawah modal
        const btnBatal = document.getElementById("btnBatalTiket");
        if (['Menunggu_Approval', 'Barang_Siap', 'Sedang_Dipinjam'].includes(transaksi.status)) {
          btnBatal.style.display = "block";
          btnBatal.onclick = () => batalkanTiket(idTrx);
        } else {
          btnBatal.style.display = "none";
        }
  } catch (err) { 
    body.innerHTML = `<p style="color:red;">Gagal: ${err.message}</p>`; 
  }
}

async function batalkanTiket(idTrx) {
  if (!confirm("Apakah Anda yakin ingin membatalkan pengajuan ini?\n\n⚠️ JIKA ANDA SUDAH MENERIMA BARANG FISIK, ANDA WAJIB MENGEMBALIKANNYA KE LABORAN.\n\nStok di sistem akan otomatis dikembalikan.")) return;

  try {
    const fd = new URLSearchParams();
    fd.append("action", "cancelTransaksi");
    fd.append("id_token", getToken());
    fd.append("idTrx", idTrx);

    const res = await fetch(LAB_API_URL, { method: "POST", body: fd });
    const result = await res.json();

    if (result.success) {
      showToast("✅ " + result.data.message, "success");
      document.getElementById("modalDetail").style.display = "none"; 
      loadTransaksiSaya(); 
      cekKetersediaanLab(); 
    } else {
      showToast("Gagal: " + result.message, "error");
    }
  } catch (err) {
    showToast("Gagal terhubung ke server.", "error");
  }
}

async function simpanKehadiranDosen(idTrx) {
  const isChecked = document.getElementById("chkDosenHadir").checked;
  const statusText = document.getElementById("statusHadir");
  const status = isChecked ? "Hadir" : "Tidak Hadir";
  
  statusText.innerText = "Menyimpan...";

  try {
    const fd = new URLSearchParams();
    fd.append("action", "updateKehadiranDosen"); fd.append("id_token", getToken()); fd.append("idTrx", idTrx); fd.append("dosenHadir", status);
    const res = await fetch(LAB_API_URL, { method: "POST", body: fd });
    const result = await res.json();
    
    if (result.success) { statusText.innerText = "Status: " + status; statusText.style.color = isChecked ? "#2E7D32" : "#C62828"; } 
    else { showToast("Gagal menyimpan: " + result.message, "error"); }
  } catch (err) { showToast("Gagal terhubung ke server.", "error"); }
}

function tambahPenggunaan(idTrx) {
  document.getElementById("tambahIdTrx").innerText = idTrx;
  document.getElementById("modalTambah").style.display = "flex";
  document.getElementById("searchTambah").value = "";
  tambahCart = {}; 
  renderTambahBarang();
}

function renderTambahBarang() {
  const container = document.getElementById("listTambahBarang");
  const keyword = (document.getElementById("searchTambah").value || "").toLowerCase();
  let allBarang = [ ...masterBHP.map(b => ({...b, jenis: "BHP", max: b.stok})), ...masterINV.map(b => ({...b, jenis: "INV", max: b.stokTersedia})) ];
  if (keyword) allBarang = allBarang.filter(b => b.nama.toLowerCase().includes(keyword) || b.kode.toLowerCase().includes(keyword));
  if (allBarang.length === 0) { container.innerHTML = "<p style='text-align:center; color:#999;'>Barang tidak ditemukan.</p>"; return; }
  container.innerHTML = allBarang.map(b => `
    <div class="barang-item">
      <div class="barang-info"><h4>${b.nama} <span style="font-size:0.7rem; background:#eee; padding:2px 6px; border-radius:4px;">${b.jenis}</span></h4><p>Stok Tersedia: ${b.max} ${b.satuan || 'pcs'} | Kode: ${b.kode}</p></div>
      <div><input type="number" min="0" max="${b.max}" value="${tambahCart[b.kode] || 0}" onchange="updateTambahCart('${b.kode}', this.value, ${b.max})" class="barang-qty" ${b.max === 0 ? 'disabled' : ''}></div>
    </div>
  `).join("");
}

function filterTambahBarang() { renderTambahBarang(); }

function updateTambahCart(kode, qty, maxStok) {
  let q = parseInt(qty) || 0;
  if (q < 0) q = 0;
  if (q > maxStok) { q = maxStok; showToast(`Maksimal ${maxStok} unit.`, "warning"); }
  if (q === 0) delete tambahCart[kode]; else tambahCart[kode] = q;
  renderTambahBarang();
}

async function submitTambahBarang() {
  const idTrx = document.getElementById("tambahIdTrx").innerText;
  const items = Object.keys(tambahCart).map(kode => {
    const jenisBarang = masterBHP.some(x => x.kode === kode) ? "BHP" : "INV";
    return { kode, jenis: jenisBarang, jumlah: tambahCart[kode] };
  });
  if (items.length === 0) { showToast("Pilih minimal 1 barang.", "error"); return; }
  const btn = document.querySelector('#modalTambah .btn-submit');
  const originalText = btn.innerText; btn.innerText = "Memproses..."; btn.disabled = true;

  try {
    const formData = new URLSearchParams();
    formData.append("action", "tambahPenggunaan"); formData.append("id_token", getToken()); formData.append("idTrx", idTrx); formData.append("items", JSON.stringify(items));
    const res = await fetch(LAB_API_URL, { method: "POST", body: formData });
    const result = await res.json();
    if (result.success) {
      showToast("✅ Pengajuan tambahan barang terkirim.", "success", 5000);
      document.getElementById("modalTambah").style.display = "none";
      loadTransaksiSaya();
    } else { showToast("Gagal: " + result.message, "error"); }
  } catch (err) { showToast("Gagal terhubung ke server.", "error"); } 
  finally { btn.innerText = originalText; btn.disabled = false; }
}

async function bukaModalKembalikan(idTrx) {
  document.getElementById("kembaliIdTrx").innerText = idTrx;
  document.getElementById("catatanKembali").value = "";
  const container = document.getElementById("listKembalikan");
  container.innerHTML = "<p>Memuat data...</p>";
  document.getElementById("modalKembalikan").style.display = "flex";

  try {
    const res = await fetch(`${LAB_API_URL}?action=getDetailTransaksi&id_token=${getToken()}&idTrx=${idTrx}`);
    const result = await res.json();
    if (!result.success) throw new Error(result.message);

    const itemsToReturn = result.data.detail.filter(d => d.jenis === "INV" && d.kondisiKembali === "" && d.catatan !== "Ditolak" && d.catatan !== "Tambah (Pending)");

    if (itemsToReturn.length === 0) {
      container.innerHTML = "<p style='color:#2ecc71; font-weight:bold;'>Semua inventaris sudah dikembalikan.</p>";
      return;
    }

    container.innerHTML = itemsToReturn.map(d => {
      const nama = masterINV.find(x => x.kode === d.kode)?.nama || d.kode;
      return `
        <div class="barang-item">
          <div class="barang-info"><h4>${nama}</h4><p>Jumlah: ${d.jumlah} ${d.satuan || 'pcs'}</p></div>
          <div style="font-weight: bold; color: var(--hijau-tosca);">WAJIB KEMBALI</div>
        </div>
      `;
    }).join("");
  } catch (err) { container.innerHTML = `<p style="color:red;">Gagal: ${err.message}</p>`; }
}

async function submitPengembalian() {
  const idTrx = document.getElementById("kembaliIdTrx").innerText;
  const catatan = document.getElementById("catatanKembali").value;
  const btn = document.querySelector('#modalKembalikan .btn-submit');
  const originalText = btn.innerText;
  btn.innerText = "Memproses..."; btn.disabled = true;

  try {
    const formData = new URLSearchParams();
    formData.append("action", "kembalikanBarang"); formData.append("id_token", getToken()); formData.append("idTrx", idTrx); formData.append("catatanAdmin", catatan);
    const res = await fetch(LAB_API_URL, { method: "POST", body: formData });
    const result = await res.json();
    if (result.success) { 
      showToast("✅ " + result.data.message, "success"); 
      document.getElementById("modalKembalikan").style.display = "none";
      loadTransaksiSaya(); 
    } else { showToast("Gagal: " + result.message, "error"); }
  } catch (err) { showToast("Gagal terhubung ke server.", "error"); } 
  finally { btn.innerText = originalText; btn.disabled = false; }
}

function alertPilihProdi() {
  const inDosen = document.getElementById("inDosen");
  if (inDosen.readOnly) { alert("Silakan pilih Program Studi terlebih dahulu!"); }
}

async function loadMasterDosen() {
  try {
    const res = await fetch(`${LAB_API_URL}?action=getMasterDosen&id_token=${getToken()}`);
    const result = await res.json();
    if (result.success) masterDosen = result.data;
  } catch (err) { console.error("Gagal load dosen", err); }
}

function updateDatalistDosen() {
  const prodi = document.getElementById("inProdi").value;
  const datalist = document.getElementById("listDosen");
  datalist.innerHTML = ""; 
  if (!prodi || prodi === "Lainnya") return;
  masterDosen.filter(d => d.prodi.toLowerCase() === prodi.toLowerCase()).forEach(d => {
    const opt = document.createElement("option"); opt.value = d.nama; datalist.appendChild(opt);
  });
}

function isWeekend(dateString) {
  const day = new Date(dateString + "T00:00:00").getDay();
  return day === 0 || day === 6; 
}

async function loadMasterPraktik() {
  try {
    const res = await fetch(`${LAB_API_URL}?action=getMasterPraktik&id_token=${getToken()}`);
    const result = await res.json();
    if (result.success) { masterPraktik = result.data; isiDropdownPraktik(); }
  } catch (err) { console.error("Gagal load master praktik", err); }
}

function isiDropdownPraktik() {
  const dlMatkul = document.getElementById("listMatkul"); dlMatkul.innerHTML = "";
  masterPraktik.filter(d => d.kategori === "Mata Kuliah").forEach(d => dlMatkul.innerHTML += `<option value="${d.nama}">`);

  const dlProsedur = document.getElementById("listProsedur"); dlProsedur.innerHTML = "";
  masterPraktik.filter(d => d.kategori === "Prosedur").forEach(d => dlProsedur.innerHTML += `<option value="${d.nama}">`);

  const dlJenis = document.getElementById("listJenisKegiatan"); dlJenis.innerHTML = "";
  masterPraktik.filter(d => d.kategori === "Jenis Kegiatan").forEach(d => dlJenis.innerHTML += `<option value="${d.nama}">`);
}