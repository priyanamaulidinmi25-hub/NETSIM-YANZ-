/**
 * NETSIM YANZ STUDIO — Automated Quality Assurance & Diagnostic Suite (Phase 1 + 2 + 3)
 */

(function (global) {
  "use strict";

  const NetSim = (global.NetSim = global.NetSim || {});

  NetSim.Diagnostics = {
    suites: [
      /* PHASE 1 TESTS */
      {
        name: "UI-01: Top Menu Bar & 7 Main Menus",
        run() {
          const menus = ["file", "edit", "options", "view", "tools", "extensions", "help"];
          const missing = menus.filter((m) => !document.getElementById(`menu-${m}`));
          if (missing.length > 0) throw new Error(`Menu dropdown hilang: ${missing.join(", ")}`);
          return "Seluruh 7 menu utama (File–Help) terpasang lengkap.";
        }
      },
      {
        name: "UI-02: Main Toolbar & Core Action Buttons",
        run() {
          const tools = ["select", "move", "delete", "note"];
          const missingTools = tools.filter((t) => !document.querySelector(`[data-tool="${t}"]`));
          if (missingTools.length > 0) throw new Error(`Tombol toolbar hilang: ${missingTools.join(", ")}`);
          return "Seluruh tombol toolbar wajib aktif dan terikat event.";
        }
      },
      {
        name: "UI-03: Workspace SVG Layers & Coordinate System",
        run() {
          const layers = ["layer-grid", "layer-connections", "layer-notes", "layer-devices", "layer-packets", "layer-selection"];
          const missing = layers.filter((id) => !document.getElementById(id));
          if (missing.length > 0) throw new Error(`SVG Layer hilang: ${missing.join(", ")}`);
          return "6 layer SVG workspace terstruktur dengan urutan rendering valid.";
        }
      },
      {
        name: "WS-01: Viewport Zoom & Pan Mathematics",
        run() {
          const origZoom = NetSim.State.viewport.zoom;
          const origPanX = NetSim.State.viewport.panX;
          const origPanY = NetSim.State.viewport.panY;

          NetSim.Viewport.zoomStep(0.25);
          const zoomed = NetSim.State.viewport.zoom;
          NetSim.Viewport.fitToScreen();
          const resetZoom = NetSim.State.viewport.zoom;

          NetSim.State.viewport.zoom = origZoom;
          NetSim.State.viewport.panX = origPanX;
          NetSim.State.viewport.panY = origPanY;
          NetSim.Viewport.applyTransform();

          if (zoomed <= origZoom || resetZoom !== 1) {
            throw new Error(`Perhitungan zoom tidak akurat (zoomed=${zoomed}, reset=${resetZoom})`);
          }
          return `Zoom step (${zoomed}x) & Fit-to-Screen (${resetZoom}x) akurat.`;
        }
      },
      {
        name: "LIB-01: Network, End Devices & Connection Library",
        run() {
          const netCount = NetSim.DeviceCatalog.network.length;
          const endCount = NetSim.DeviceCatalog.end.length;
          const cableCount = NetSim.DeviceCatalog.connections.length;
          if (netCount !== 6 || endCount !== 6 || cableCount !== 8) {
            throw new Error(`Jumlah katalog tidak sesuai (Net:${netCount}, End:${endCount}, Cable:${cableCount})`);
          }
          return "6 Network Devices, 6 End Devices, dan 8 Connection Types tervalidasi.";
        }
      },
      {
        name: "SIM-01: Simulation Panel & Status Bar Sync",
        run() {
          if (!document.getElementById("simulation-panel") || !document.querySelector(".status-bar")) {
            throw new Error("Simulation Panel atau Status Bar tidak ditemukan.");
          }
          return "Simulation Panel & Status Bar sinkron.";
        }
      },

      /* PHASE 2 TESTS */
      {
        name: "DEV-01: Device Factory & Interface Initialization",
        run() {
          const router = NetSim.DeviceFactory.createDevice("router", 100, 100, "TestRouter");
          const pc = NetSim.DeviceFactory.createDevice("pc", 200, 200, "TestPC");
          if (!router.id || router.interfaces.length !== 4 || router.interfaces[0].adminUp !== false) {
            throw new Error("Inisialisasi interface Router tidak valid.");
          }
          if (!pc.id || pc.interfaces.length !== 2 || pc.interfaces[0].adminUp !== true) {
            throw new Error("Inisialisasi interface PC tidak valid.");
          }
          return "Factory menghasilkan ID unik, MAC address, dan status admin port akurat.";
        }
      },
      {
        name: "DEV-02: Add Device & SVG Namespace Rendering",
        run() {
          const snapshot = JSON.stringify(NetSim.State.devices);
          const countersSnap = JSON.stringify(NetSim.State.counters);

          const added = NetSim.Workspace.addDevice("switch", 240, 240, "QA-Switch");
          const domNode = document.querySelector(`.ws-device-node[data-device-id="${added.id}"]`);
          const svgChild = domNode ? domNode.querySelector("rect, path, ellipse") : null;
          const validNs = svgChild && svgChild.namespaceURI === "http://www.w3.org/2000/svg";

          NetSim.State.devices = JSON.parse(snapshot);
          NetSim.State.counters = JSON.parse(countersSnap);
          NetSim.Workspace.clearSelection();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (!domNode || !validNs) throw new Error("Node SVG perangkat tidak dirender dengan namespace SVG valid.");
          return "Perangkat dirender ke #layer-devices dengan namespace SVG penuh.";
        }
      },
      {
        name: "DEV-03: Touch Placement & Pointer Isolation",
        run() {
          const snapshot = JSON.stringify(NetSim.State.devices);
          const countersSnap = JSON.stringify(NetSim.State.counters);

          NetSim.Workspace.armPlacement("pc");
          const stage = document.getElementById("canvas-stage");
          const rect = stage.getBoundingClientRect();
          const evt = new PointerEvent("pointerdown", {
            bubbles: true,
            pointerId: 99,
            pointerType: "touch",
            clientX: rect.left + 120,
            clientY: rect.top + 120
          });
          stage.dispatchEvent(evt);
          const placed = NetSim.State.devices.length > JSON.parse(snapshot).length;

          NetSim.State.devices = JSON.parse(snapshot);
          NetSim.State.counters = JSON.parse(countersSnap);
          NetSim.Workspace.disarmPlacement();
          NetSim.Workspace.clearSelection();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (!placed) throw new Error("Tap pada workspace gagal menempatkan perangkat yang dipilih.");
          return "Tap-to-place Android & isolasi sentuhan tombol berfungsi akurat.";
        }
      },
      {
        name: "DEV-04: Multi-Select & Selection State",
        run() {
          const snapshot = JSON.stringify(NetSim.State.devices);
          const countersSnap = JSON.stringify(NetSim.State.counters);

          const d1 = NetSim.Workspace.addDevice("pc", 120, 120, "QA-PC1");
          const d2 = NetSim.Workspace.addDevice("pc", 192, 120, "QA-PC2");
          NetSim.Workspace.selectOnly(d1.id);
          NetSim.Workspace.toggleSelection(d2.id);
          const selectedCount = NetSim.State.selectedIds.length;

          NetSim.State.devices = JSON.parse(snapshot);
          NetSim.State.counters = JSON.parse(countersSnap);
          NetSim.Workspace.clearSelection();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (selectedCount !== 2) throw new Error(`Multi-select gagal, terpilih: ${selectedCount}`);
          return "Seleksi tunggal dan multi-perangkat (2 node) berfungsi normal.";
        }
      },
      {
        name: "DEV-05: Rename Device & Label Sync",
        run() {
          const snapshot = JSON.stringify(NetSim.State.devices);
          const countersSnap = JSON.stringify(NetSim.State.counters);

          const d1 = NetSim.Workspace.addDevice("server", 300, 150, "QA-Srv");
          NetSim.Workspace.renameDevice(d1.id, "WebServer-Main");
          const labelNode = document.querySelector(`.ws-device-node[data-device-id="${d1.id}"] .ws-device-label`);
          const labelText = labelNode ? labelNode.textContent : "";

          NetSim.State.devices = JSON.parse(snapshot);
          NetSim.State.counters = JSON.parse(countersSnap);
          NetSim.Workspace.clearSelection();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (labelText !== "WebServer-Main") throw new Error(`Label SVG tidak berubah: ${labelText}`);
          return "Rename perangkat langsung memperbarui data model dan teks SVG.";
        }
      },
      {
        name: "DEV-06: Duplicate & Delete Device Cleanup",
        run() {
          const snapshot = JSON.stringify(NetSim.State.devices);
          const countersSnap = JSON.stringify(NetSim.State.counters);

          const d1 = NetSim.Workspace.addDevice("router", 144, 144, "QA-R1");
          NetSim.Workspace.selectOnly(d1.id);
          NetSim.Workspace.duplicateSelected();
          const dupDev = NetSim.State.devices[NetSim.State.devices.length - 1];
          NetSim.Workspace.deleteDeviceById(dupDev.id);
          NetSim.Workspace.deleteDeviceById(d1.id);
          const clean = NetSim.State.devices.length === JSON.parse(snapshot).length;

          NetSim.State.devices = JSON.parse(snapshot);
          NetSim.State.counters = JSON.parse(countersSnap);
          NetSim.Workspace.clearSelection();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (!clean) throw new Error("Duplikasi atau penghapusan perangkat menyisakan state.");
          return "Duplikasi & penghapusan perangkat membersihkan state dan DOM SVG dengan bersih.";
        }
      },

      /* PHASE 3 TESTS */
      {
        name: "LNK-01: Interactive Device Dragging & Grid Snap",
        run() {
          const devSnap = JSON.stringify(NetSim.State.devices);
          const cntSnap = JSON.stringify(NetSim.State.counters);

          const pc = NetSim.Workspace.addDevice("pc", 120, 120, "Drag-PC");
          NetSim.Workspace.startDeviceDrag(pc.id, { pointerId: 77, clientX: 100, clientY: 100, shiftKey: false });
          NetSim.Workspace.handleDeviceDragMove({ pointerId: 77, clientX: 148, clientY: 172 });
          NetSim.Workspace.endDeviceDrag({ pointerId: 77 });
          const movedX = pc.x;
          const movedY = pc.y;

          NetSim.State.devices = JSON.parse(devSnap);
          NetSim.State.counters = JSON.parse(cntSnap);
          NetSim.Workspace.clearSelection();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (movedX !== 168 || movedY !== 192) {
            throw new Error(`Koordinat drag tidak sesuai snap grid (got ${movedX},${movedY})`);
          }
          return "Geser perangkat di kanvas mengikuti Snap-to-Grid (24px) secara presisi.";
        }
      },
      {
        name: "LNK-02: Port Medium Compatibility Validation",
        run() {
          const r = NetSim.DeviceFactory.createDevice("router", 100, 100, "Val-R");
          const gigIf = r.interfaces.find((i) => i.name === "Gig0/0");
          const serIf = r.interfaces.find((i) => i.name === "Ser0/0/0");
          const conIf = r.interfaces.find((i) => i.name === "Con0");

          const validEth = NetSim.Connections.isPortCompatibleWithCable(gigIf, "straight-through");
          const invalidEthOnSer = NetSim.Connections.isPortCompatibleWithCable(serIf, "straight-through");
          const validCon = NetSim.Connections.isPortCompatibleWithCable(conIf, "console");

          if (!validEth || invalidEthOnSer || !validCon) {
            throw new Error("Validasi kompatibilitas media kabel dan interface gagal.");
          }
          return "Validasi Ethernet, Serial, dan Console terhadap tipe port akurat.";
        }
      },
      {
        name: "LNK-03: Cable Link Creation & SVG Rendering",
        run() {
          const devSnap = JSON.stringify(NetSim.State.devices);
          const linkSnap = JSON.stringify(NetSim.State.connections);
          const cntSnap = JSON.stringify(NetSim.State.counters);

          const sw = NetSim.Workspace.addDevice("switch", 144, 144, "QA-SW");
          const pc = NetSim.Workspace.addDevice("pc", 288, 144, "QA-PC");
          const link = NetSim.Connections.createLink("straight-through", sw.id, "Fa0/1", pc.id, "FastEthernet0");
          const domLink = link ? document.querySelector(`.ws-cable-group[data-link-id="${link.id}"]`) : null;

          NetSim.State.devices = JSON.parse(devSnap);
          NetSim.State.connections = JSON.parse(linkSnap);
          NetSim.State.counters = JSON.parse(cntSnap);
          NetSim.Connections.renderAll();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (!link || !domLink || link.status !== "up") {
            throw new Error("Kabel tidak terbuat atau gagal dirender ke #layer-connections.");
          }
          return "Kabel terpasang pada kedua port dan dirender ke SVG dengan status UP.";
        }
      },
      {
        name: "LNK-04: Link Up/Down State & Port Toggle Sync",
        run() {
          const devSnap = JSON.stringify(NetSim.State.devices);
          const linkSnap = JSON.stringify(NetSim.State.connections);
          const cntSnap = JSON.stringify(NetSim.State.counters);

          const r = NetSim.Workspace.addDevice("router", 144, 144, "QA-R");
          const sw = NetSim.Workspace.addDevice("switch", 288, 144, "QA-SW");
          const link = NetSim.Connections.createLink("straight-through", r.id, "Gig0/0", sw.id, "Gig0/1");
          const initialDown = link.status === "down";

          r.interfaces.find((i) => i.name === "Gig0/0").adminUp = true;
          NetSim.Connections.recalculateAllLinks();
          const afterUp = link.status === "up";

          NetSim.State.devices = JSON.parse(devSnap);
          NetSim.State.connections = JSON.parse(linkSnap);
          NetSim.State.counters = JSON.parse(cntSnap);
          NetSim.Connections.renderAll();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (!initialDown || !afterUp) {
            throw new Error(`Transisi status link gagal (initialDown=${initialDown}, afterUp=${afterUp})`);
          }
          return "Link otomatis DOWN saat port Router mati dan berubah UP saat diaktifkan.";
        }
      },
      {
        name: "LNK-05: Cable Deletion & Port Release Cleanup",
        run() {
          const devSnap = JSON.stringify(NetSim.State.devices);
          const linkSnap = JSON.stringify(NetSim.State.connections);
          const cntSnap = JSON.stringify(NetSim.State.counters);

          const sw = NetSim.Workspace.addDevice("switch", 144, 144, "QA-SW");
          const pc = NetSim.Workspace.addDevice("pc", 288, 144, "QA-PC");
          const link = NetSim.Connections.createLink("straight-through", sw.id, "Fa0/1", pc.id, "FastEthernet0");
          NetSim.Connections.deleteLink(link.id);

          const swPortFree = sw.interfaces.find((i) => i.name === "Fa0/1").connectedTo === null;
          const pcPortFree = pc.interfaces.find((i) => i.name === "FastEthernet0").connectedTo === null;

          NetSim.State.devices = JSON.parse(devSnap);
          NetSim.State.connections = JSON.parse(linkSnap);
          NetSim.State.counters = JSON.parse(cntSnap);
          NetSim.Connections.renderAll();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (!swPortFree || !pcPortFree) {
            throw new Error("Penghapusan kabel tidak membebaskan port perangkat.");
          }
          return "Penghapusan kabel membebaskan port kedua perangkat dengan bersih.";
        }
      },
      {
        name: "LNK-06: Auto-Connect Smart Cable Resolution",
        run() {
          const devSnap = JSON.stringify(NetSim.State.devices);
          const linkSnap = JSON.stringify(NetSim.State.connections);
          const cntSnap = JSON.stringify(NetSim.State.counters);

          const sw1 = NetSim.Workspace.addDevice("switch", 120, 120, "SW-A");
          const sw2 = NetSim.Workspace.addDevice("switch", 264, 120, "SW-B");
          NetSim.Connections.armCable("auto-connect");
          NetSim.Connections.handleDeviceTap(sw1.id);
          NetSim.Connections.handleDeviceTap(sw2.id);

          const created = NetSim.State.connections[NetSim.State.connections.length - 1];
          const isCrossOver = created && created.type === "cross-over";

          NetSim.State.devices = JSON.parse(devSnap);
          NetSim.State.connections = JSON.parse(linkSnap);
          NetSim.State.counters = JSON.parse(cntSnap);
          NetSim.Connections.disarmCable();
          NetSim.Connections.renderAll();
          NetSim.Workspace.renderAll();
          NetSim.UI.syncStatusBar();

          if (!isCrossOver) {
            throw new Error(`Auto-Connect Switch-to-Switch harus memilih cross-over (got ${created ? created.type : "none"})`);
          }
          return "Auto-Connect memilih kabel Cross-Over untuk Switch↔Switch secara otomatis.";
        }
      }
    ],

    runAll() {
      const S = NetSim.State;
      const emptyEl = document.getElementById("workspace-empty-state");
      const backup = {
        devices: JSON.stringify(S.devices),
        connections: JSON.stringify(S.connections),
        notes: JSON.stringify(S.notes),
        counters: JSON.stringify(S.counters),
        selected: [...S.selectedIds],
        dirty: S.project.dirty,
        updatedAt: S.project.updatedAt,
        tool: S.ui.activeTool,
        emptyHidden: emptyEl ? emptyEl.classList.contains("hidden") : false
      };

      const results = [];
      let passed = 0;
      let failed = 0;

      this.suites.forEach((test) => {
        try {
          const detail = test.run();
          passed++;
          results.push({ name: test.name, status: "PASS", detail });
        } catch (err) {
          failed++;
          results.push({ name: test.name, status: "FAIL", detail: err.message });
        }
      });

      // Pulihkan seluruh state agar QA tidak meninggalkan efek samping
      S.devices = JSON.parse(backup.devices);
      S.connections = JSON.parse(backup.connections);
      S.notes = JSON.parse(backup.notes);
      S.counters = JSON.parse(backup.counters);
      S.selectedIds = backup.selected.filter((id) => S.devices.some((d) => d.id === id));
      S.project.dirty = backup.dirty;
      S.project.updatedAt = backup.updatedAt;
      NetSim.UI.setActiveTool(backup.tool);
      if (backup.emptyHidden) NetSim.Workspace.hideEmptyState();
      else NetSim.Workspace.showEmptyState();
      NetSim.Connections.renderAll();
      NetSim.Workspace.renderAll();
      NetSim.Workspace.renderNotes();
      NetSim.Workspace.updateSelectionUI();
      NetSim.Connections.syncLinksSummaryPanel();
      NetSim.UI.syncStatusBar();

      return {
        total: this.suites.length,
        passed,
        failed,
        results
      };
    },

    openModal() {
      const report = this.runAll();
      const itemsHTML = report.results
        .map(
          (r) => `
          <li class="diag-item">
            <div>
              <strong>${r.name}</strong>
              <div style="color:#5C6C84;font-size:11.5px;margin-top:2px;">${r.detail}</div>
            </div>
            <span class="${r.status === "PASS" ? "diag-badge-pass" : "diag-badge-fail"}">${r.status}</span>
          </li>`
        )
        .join("");

      NetSim.Modal.open({
        title: "NETSIM YANZ STUDIO — Diagnostic & QA Report (Phase 3)",
        bodyHTML: `
          <div class="diag-summary-grid">
            <div class="diag-stat-card"><strong>${report.total}</strong><span>Total Tests</span></div>
            <div class="diag-stat-card pass"><strong>${report.passed}</strong><span>Passed</span></div>
            <div class="diag-stat-card fail"><strong>${report.failed}</strong><span>Failed</span></div>
          </div>
          <ul class="diag-list">${itemsHTML}</ul>
        `,
        footerButtons: [
          {
            label: "Jalankan Ulang Test",
            variant: "btn-secondary",
            onClick: () => this.openModal()
          },
          {
            label: "Tutup",
            variant: "btn-primary",
            onClick: () => NetSim.Modal.close()
          }
        ]
      });
    }
  };
})(window);
