/* ═══════════════════════════════════════════════════════════════
   Manga Downloader — Client-side JavaScript
   ═══════════════════════════════════════════════════════════════ */

(() => {
  "use strict";

  // ─── DOM references ───
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const searchInput   = $("#search-input");
  const searchSpinner = $("#search-spinner");
  const resultsGrid   = $("#results-grid");
  const noResults     = $("#no-results");

  const detailContent = $("#detail-content");
  const detailLoading = $("#detail-loading");
  const backBtn       = $("#back-btn");

  const tasksList     = $("#tasks-list");
  const noTasks       = $("#no-tasks");
  const filesList     = $("#files-list");
  const noFiles       = $("#no-files");
  const activeBadge   = $("#active-badge");

  const langSelect    = $("#lang-select");

  const modal         = $("#download-modal");
  const modalClose    = $("#modal-close");
  const dlFormat      = $("#dl-format");
  const dlStart       = $("#dl-start");
  const dlEnd         = $("#dl-end");
  const dlConfirm     = $("#dl-confirm");

  // ─── State ───
  let searchTimeout = null;
  let currentMangaId = null;
  let currentMangaTitle = "";

  function getLang() { return langSelect.value; }
  let pollInterval = null;

  // ─── Navigation ───
  function showView(name) {
    $$(".view").forEach((v) => v.classList.remove("active"));
    $(`#view-${name}`).classList.add("active");

    $$(".nav-btn").forEach((b) => b.classList.remove("active"));
    const navBtn = $(`[data-view="${name}"]`);
    if (navBtn) navBtn.classList.add("active");

    if (name === "downloads") {
      refreshTasks();
      refreshFiles();
      startPolling();
    } else {
      stopPolling();
    }
  }

  $$(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.dataset.view));
  });

  $("#logo-link").addEventListener("click", (e) => {
    e.preventDefault();
    showView("search");
  });

  backBtn.addEventListener("click", () => showView("search"));

  // Re-search when language changes
  langSelect.addEventListener("change", () => {
    const q = searchInput.value.trim();
    if (q) doSearch(q);
  });

  // ─── Search ───
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimeout);
    const q = searchInput.value.trim();
    if (!q) {
      resultsGrid.innerHTML = "";
      noResults.classList.add("hidden");
      return;
    }
    searchTimeout = setTimeout(() => doSearch(q), 400);
  });

  async function doSearch(query) {
    searchSpinner.classList.remove("hidden");
    noResults.classList.add("hidden");
    try {
      const resp = await fetch(`/api/search?title=${encodeURIComponent(query)}&lang=${getLang()}`);
      const json = await resp.json();
      renderResults(json.data || []);
    } catch (err) {
      console.error("Search failed:", err);
      resultsGrid.innerHTML = "";
      noResults.textContent = "Search failed. Is the server running?";
      noResults.classList.remove("hidden");
    } finally {
      searchSpinner.classList.add("hidden");
    }
  }

  function renderResults(mangas) {
    resultsGrid.innerHTML = "";
    if (!mangas.length) {
      noResults.classList.remove("hidden");
      return;
    }
    noResults.classList.add("hidden");
    mangas.forEach((m, i) => {
      const card = document.createElement("div");
      card.className = "manga-card";
      card.style.animationDelay = `${i * 0.04}s`;
      card.innerHTML = `
        <img class="manga-card-cover"
             src="${m.cover || ''}"
             alt="${esc(m.title)}"
             loading="lazy"
             onerror="this.style.display='none'" />
        <div class="manga-card-body">
          <div class="manga-card-title">${esc(m.title)}</div>
          <div class="manga-card-meta">${esc(m.author || "Unknown author")}${m.year ? ` · ${m.year}` : ""}</div>
        </div>
      `;
      card.addEventListener("click", () => openDetail(m.id));
      resultsGrid.appendChild(card);
    });
  }

  // ─── Detail ───
  async function openDetail(mangaId) {
    showView("detail");
    detailLoading.classList.remove("hidden");
    detailContent.innerHTML = "";

    try {
      const resp = await fetch(`/api/manga/${mangaId}?lang=${getLang()}`);
      const m = await resp.json();
      currentMangaId = m.id;
      currentMangaTitle = m.title;
      renderDetail(m);
    } catch (err) {
      console.error("Detail fetch failed:", err);
      detailContent.innerHTML = `<p class="empty-state">Failed to load manga details.</p>`;
    } finally {
      detailLoading.classList.add("hidden");
    }
  }

  function renderDetail(m) {
    const tagsHtml = (m.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("");
    const chaptersHtml = (m.chapters || [])
      .map(
        (ch) => `
        <tr>
          <td class="ch-number">${ch.chapter != null ? `Ch. ${ch.chapter}` : "—"}</td>
          <td>${esc(ch.title || "")}</td>
          <td>${ch.volume ? `Vol. ${ch.volume}` : "—"}</td>
          <td>${esc(ch.group || "—")}</td>
        </tr>`
      )
      .join("");

    detailContent.innerHTML = `
      <div class="detail-header">
        <div class="detail-cover">
          ${m.cover ? `<img src="${m.cover}" alt="${esc(m.title)}" />` : ""}
        </div>
        <div class="detail-info">
          <h1 class="detail-title">${esc(m.title)}</h1>
          <div class="detail-author">${esc(m.author || "Unknown author")}</div>
          <div class="detail-tags">${tagsHtml}</div>
          <div class="detail-meta-row">
            <div class="detail-meta-item"><span>Status</span>${capitalize(m.status || "unknown")}</div>
            <div class="detail-meta-item"><span>Year</span>${m.year || "—"}</div>
            <div class="detail-meta-item"><span>Chapters</span>${m.chapters ? m.chapters.length : 0}</div>
          </div>
          ${m.description ? `<div class="detail-desc">${esc(m.description)}</div>` : ""}
          <button class="btn-primary" id="detail-download-btn">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            Download
          </button>
        </div>
      </div>

      ${
        m.chapters && m.chapters.length
          ? `<h2 class="section-title">Chapters (${m.chapters.length})</h2>
             <div style="overflow-x:auto">
               <table class="chapters-table">
                 <thead><tr><th>Chapter</th><th>Title</th><th>Volume</th><th>Group</th></tr></thead>
                 <tbody>${chaptersHtml}</tbody>
               </table>
             </div>`
          : `<p class="empty-state">No English chapters available.</p>`
      }
    `;

    $("#detail-download-btn").addEventListener("click", openModal);
  }

  // ─── Download Modal ───
  function openModal() {
    modal.classList.remove("hidden");
    $("#modal-title").textContent = `Download — ${currentMangaTitle}`;
    dlStart.value = "";
    dlEnd.value = "";
  }

  modalClose.addEventListener("click", () => modal.classList.add("hidden"));
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });

  dlConfirm.addEventListener("click", async () => {
    if (!currentMangaId) return;

    const body = {
      manga_id: currentMangaId,
      manga_title: currentMangaTitle,
      format: dlFormat.value,
    };
    body.language = getLang();
    if (dlStart.value.trim()) body.start_chapter = dlStart.value.trim();
    if (dlEnd.value.trim()) body.end_chapter = dlEnd.value.trim();

    try {
      dlConfirm.disabled = true;
      dlConfirm.textContent = "Starting…";
      const resp = await fetch("/api/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await resp.json();
      if (json.error) {
        alert(`Error: ${json.error}`);
      } else {
        modal.classList.add("hidden");
        showView("downloads");
      }
    } catch (err) {
      alert("Failed to start download.");
    } finally {
      dlConfirm.disabled = false;
      dlConfirm.innerHTML = `
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        Start Download
      `;
    }
  });

  // ─── Downloads View ───
  async function refreshTasks() {
    try {
      const resp = await fetch("/api/tasks");
      const tasks = await resp.json();
      renderTasks(tasks);
    } catch { /* ignore */ }
  }

  async function refreshFiles() {
    try {
      const resp = await fetch("/api/downloads");
      const files = await resp.json();
      renderFiles(files);
    } catch { /* ignore */ }
  }

  function renderTasks(tasks) {
    if (!tasks.length) {
      tasksList.innerHTML = "";
      noTasks.classList.remove("hidden");
      activeBadge.classList.add("hidden");
      return;
    }
    noTasks.classList.add("hidden");

    const active = tasks.filter((t) => t.status === "downloading" || t.status === "queued").length;
    if (active > 0) {
      activeBadge.textContent = active;
      activeBadge.classList.remove("hidden");
    } else {
      activeBadge.classList.add("hidden");
    }

    tasksList.innerHTML = tasks
      .map(
        (t) => `
        <div class="task-card">
          <div class="task-info">
            <div class="task-title">${esc(t.manga_title)}</div>
            <div class="task-status">
              <span class="status-dot ${t.status}"></span>
              ${capitalize(t.status)}
              ${t.format ? ` · ${t.format.toUpperCase()}` : ""}
              ${t.error ? ` — <span style="color:var(--red)">${esc(t.error)}</span>` : ""}
            </div>
            ${
              t.log && t.log.length
                ? `<div class="task-log">${t.log.map(esc).join("<br>")}</div>`
                : ""
            }
          </div>
        </div>`
      )
      .join("");
  }

  function renderFiles(files) {
    if (!files.length) {
      filesList.innerHTML = "";
      noFiles.classList.remove("hidden");
      return;
    }
    noFiles.classList.add("hidden");
    filesList.innerHTML = files
      .map(
        (f) => `
        <div class="file-card">
          <span class="file-name">${f.type === "dir" ? "📁" : "📄"} ${esc(f.name)}</span>
          <span class="file-size">${formatSize(f.size)}</span>
        </div>`
      )
      .join("");
  }

  function startPolling() {
    stopPolling();
    pollInterval = setInterval(() => {
      refreshTasks();
      refreshFiles();
    }, 3000);
  }

  function stopPolling() {
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
  }

  // ─── Helpers ───
  function esc(str) {
    const div = document.createElement("div");
    div.textContent = str || "";
    return div.innerHTML;
  }

  function capitalize(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
  }

  function formatSize(bytes) {
    if (!bytes) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  // ─── Keyboard ───
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") modal.classList.add("hidden");
    if (e.key === "/" && document.activeElement !== searchInput) {
      e.preventDefault();
      showView("search");
      searchInput.focus();
    }
  });
})();
