/**
 * NETSIM YANZ STUDIO — Core Application Architecture (Packet Tracer Style)
 * Features: Device Factory, Interactive Canvas Dragging, Cable & Port Wiring Engine,
 * Auto-Connect, Real-Time Link Status, IPv4/VLAN/Routing/DHCP/DNS, IOS CLI,
 * Undo/Redo, Import/Export & Step-by-Step Packet Simulation.
 */

(function (global) {
  "use strict";

  const NetSim = (global.NetSim = global.NetSim || {});

  function escapeHtml(str) {
    const s = str === null || str === undefined ? "" : str;
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function ipToInt(ip) {
    const m = String(ip || "").trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return null;
    const o = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    if (o.some((x) => isNaN(x) || x < 0 || x > 255)) return null;
    return (((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0);
  }

  function intToIp(n) {
    const u = n >>> 0;
    return [(u >>> 24) & 255, (u >>> 16) & 255, (u >>> 8) & 255, u & 255].join(".");
  }

  function maskToPrefix(mask) {
    const mInt = ipToInt(mask);
    if (mInt === null) return 24;
    let count = 0;
    let seenZero = false;
    for (let i = 31; i >= 0; i--) {
      const bit = (mInt >>> i) & 1;
      if (bit === 1) {
        if (seenZero) return 24;
        count++;
      } else {
        seenZero = true;
      }
    }
    return count;
  }

  function sameSubnet(ipA, maskA, ipB, maskB) {
    const a = ipToInt(ipA);
    const b = ipToInt(ipB);
    const mA = ipToInt(maskA || "255.255.255.0");
    const mB = ipToInt(maskB || maskA || "255.255.255.0");
    if (a === null || b === null || mA === null) return false;
    const mask = mB !== null && mB === mA ? mA : mA;
    return ((a & mask) >>> 0) === ((b & mask) >>> 0);
  }

  /* ========================================================================
     1. APPLICATION STATE STORE & UNDO/REDO HISTORY
     ======================================================================== */
  NetSim.State = {
    version: "2.0.0-pt-style",
    project: {
      id: "proj_" + Date.now(),
      name: "Untitled-Topology.netsim",
      author: "Priyana Maulidin",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      dirty: false
    },
    ui: {
      activeTool: "select",
      multiSelectMode: false,
      workspaceMode: "logical",
      simMode: "realtime",
      simSubTab: "events",
      selectedCategory: "network",
      armedDeviceType: null,
      armedCableType: null,
      pendingLink: null,
      pendingPduFromId: null,
      showGrid: true,
      snapToGrid: true,
      gridSize: 24,
      showLabels: true,
      showPortLabels: true
    },
    viewport: {
      panX: 0,
      panY: 0,
      zoom: 1,
      minZoom: 0.3,
      maxZoom: 2.5
    },
    devices: [],
    connections: [],
    notes: [],
    events: [],
    selectedIds: [],
    counters: {},
    history: {
      past: [],
      future: [],
      max: 25
    }
  };

  NetSim.History = {
    snapshot() {
      const s = NetSim.State;
      return JSON.stringify({
        devices: s.devices,
        connections: s.connections,
        notes: s.notes,
        counters: s.counters
      });
    },

    push() {
      const h = NetSim.State.history;
      h.past.push(this.snapshot());
      if (h.past.length > h.max) h.past.shift();
      h.future = [];
    },

    apply(raw) {
      if (!raw) return;
      const data = JSON.parse(raw);
      const s = NetSim.State;
      s.devices = Array.isArray(data.devices) ? data.devices : [];
      s.connections = Array.isArray(data.connections) ? data.connections : [];
      s.notes = Array.isArray(data.notes) ? data.notes : [];
      s.counters = data.counters && typeof data.counters === "object" ? data.counters : {};
      s.selectedIds = s.selectedIds.filter((id) => s.devices.some((d) => d.id === id));
      s.project.dirty = true;

      if (s.devices.length > 0 || s.notes.length > 0) NetSim.Workspace.hideEmptyState();
      else NetSim.Workspace.showEmptyState();

      NetSim.Connections.renderAll();
      NetSim.Connections.syncLinksSummaryPanel();
      NetSim.Workspace.renderNotes();
      NetSim.Workspace.renderAll();
      NetSim.Workspace.updateSelectionUI();
      NetSim.UI.syncStatusBar();
    },

    undo() {
      const h = NetSim.State.history;
      if (h.past.length === 0) {
        NetSim.Notify.show("Tidak ada langkah untuk di-Undo.", "info", 1500);
        return;
      }
      h.future.push(this.snapshot());
      const prev = h.past.pop();
      this.apply(prev);
      NetSim.Notify.show("Undo berhasil.", "info", 1400);
    },

    redo() {
      const h = NetSim.State.history;
      if (h.future.length === 0) {
        NetSim.Notify.show("Tidak ada langkah untuk di-Redo.", "info", 1500);
        return;
      }
      h.past.push(this.snapshot());
      const next = h.future.pop();
      this.apply(next);
      NetSim.Notify.show("Redo berhasil.", "info", 1400);
    }
  };

  /* ========================================================================
     2. ORIGINAL SVG DEVICE & CABLE CATALOG
     ======================================================================== */
  NetSim.DeviceCatalog = {
    network: [
      {
        id: "router",
        name: "Router",
        prefix: "Router",
        model: "NS-R2911",
        category: "network",
        interfaces: ["Gig0/0", "Gig0/1", "Ser0/0/0", "Con0"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <ellipse cx="24" cy="23" rx="20" ry="9" fill="#1E60AA"/>
          <rect x="4" y="13" width="40" height="10" fill="#2878D0"/>
          <ellipse cx="24" cy="13" rx="20" ry="9" fill="#4A96E8" stroke="#17243A" stroke-width="1.3"/>
          <path d="M16 10L21 13L16 16M32 10L27 13L32 16M24 7V11M24 15V19" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" fill="none"/>
        </svg>`
      },
      {
        id: "switch",
        name: "Switch",
        prefix: "Switch",
        model: "NS-S2960",
        category: "network",
        interfaces: ["Fa0/1", "Fa0/2", "Fa0/3", "Fa0/4", "Gig0/1", "Con0"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <rect x="4" y="10" width="40" height="16" rx="3" fill="#2878D0" stroke="#17243A" stroke-width="1.3"/>
          <path d="M10 15H22L19 12M38 15H26L29 12M10 21H22L19 24M38 21H26L29 24" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" fill="none"/>
        </svg>`
      },
      {
        id: "hub",
        name: "Hub",
        prefix: "Hub",
        model: "NS-H100",
        category: "network",
        interfaces: ["Eth0", "Eth1", "Eth2", "Eth3"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <rect x="5" y="11" width="38" height="14" rx="2.5" fill="#4A658A" stroke="#17243A" stroke-width="1.3"/>
          <path d="M11 18H37M33 14L37 18L33 22M15 14L11 18L15 22" stroke="#EAF3FF" stroke-width="1.8" stroke-linecap="round" fill="none"/>
        </svg>`
      },
      {
        id: "wireless-router",
        name: "Wireless Router",
        prefix: "WRouter",
        model: "NS-WR300",
        category: "network",
        interfaces: ["Internet", "LAN1", "LAN2", "WLAN0"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <path d="M14 14V5M34 14V5" stroke="#17243A" stroke-width="2" stroke-linecap="round"/>
          <path d="M10 8C12 6 16 6 18 8M30 8C32 6 36 6 38 8" stroke="#2878D0" stroke-width="1.5" fill="none" stroke-linecap="round"/>
          <rect x="6" y="14" width="36" height="14" rx="3" fill="#2878D0" stroke="#17243A" stroke-width="1.3"/>
          <circle cx="14" cy="21" r="1.6" fill="#4ADE80"/>
          <circle cx="20" cy="21" r="1.6" fill="#FFFFFF"/>
          <circle cx="26" cy="21" r="1.6" fill="#FFFFFF"/>
        </svg>`
      },
      {
        id: "access-point",
        name: "Access Point",
        prefix: "AP",
        model: "NS-AP120",
        category: "network",
        interfaces: ["Port0", "Radio0"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <path d="M16 11C20 7 28 7 32 11M12 8C18 2 30 2 36 8" stroke="#2878D0" stroke-width="1.7" fill="none" stroke-linecap="round"/>
          <rect x="10" y="15" width="28" height="12" rx="6" fill="#EAF3FF" stroke="#17243A" stroke-width="1.4"/>
          <circle cx="24" cy="21" r="2.2" fill="#2878D0"/>
        </svg>`
      },
      {
        id: "firewall",
        name: "Firewall",
        prefix: "Firewall",
        model: "NS-FW550",
        category: "network",
        interfaces: ["Outside", "Inside", "DMZ"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <rect x="7" y="7" width="34" height="22" rx="3" fill="#B91C1C" stroke="#17243A" stroke-width="1.3"/>
          <path d="M7 14H41M7 21H41M18 7V14M30 7V14M13 14V21M24 14V21M35 14V21M18 21V29M30 21V29" stroke="#FCA5A5" stroke-width="1.2"/>
        </svg>`
      }
    ],
    end: [
      {
        id: "pc",
        name: "PC",
        prefix: "PC",
        model: "NS-PC01",
        category: "end",
        interfaces: ["FastEthernet0", "RS232"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <rect x="10" y="5" width="28" height="19" rx="2" fill="#17243A"/>
          <rect x="12.5" y="7.5" width="23" height="14" fill="#EAF3FF"/>
          <path d="M20 24H28L30 29H18L20 24Z" fill="#64748B"/>
          <rect x="13" y="29" width="22" height="2.5" rx="1" fill="#17243A"/>
        </svg>`
      },
      {
        id: "laptop",
        name: "Laptop",
        prefix: "Laptop",
        model: "NS-LP01",
        category: "end",
        interfaces: ["FastEthernet0", "Wireless0"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <rect x="11" y="6" width="26" height="17" rx="2" fill="#17243A"/>
          <rect x="13.5" y="8.5" width="21" height="12" fill="#EAF3FF"/>
          <path d="M6 23H42L39 28H9L6 23Z" fill="#94A3B8" stroke="#17243A" stroke-width="1.2"/>
        </svg>`
      },
      {
        id: "server",
        name: "Server",
        prefix: "Server",
        model: "NS-SRV01",
        category: "end",
        interfaces: ["FastEthernet0", "GigabitEthernet1"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <rect x="15" y="4" width="18" height="28" rx="2.5" fill="#17243A"/>
          <rect x="18" y="8" width="12" height="4" rx="1" fill="#2878D0"/>
          <rect x="18" y="15" width="12" height="4" rx="1" fill="#2878D0"/>
          <circle cx="20" cy="25" r="1.5" fill="#4ADE80"/>
          <circle cx="24" cy="25" r="1.5" fill="#63B3ED"/>
        </svg>`
      },
      {
        id: "printer",
        name: "Printer",
        prefix: "Printer",
        model: "NS-PRN01",
        category: "end",
        interfaces: ["FastEthernet0"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <rect x="15" y="5" width="18" height="7" fill="#FFFFFF" stroke="#17243A" stroke-width="1.2"/>
          <rect x="9" y="11" width="30" height="13" rx="2.5" fill="#475569" stroke="#17243A" stroke-width="1.2"/>
          <rect x="14" y="19" width="20" height="11" fill="#EAF3FF" stroke="#17243A" stroke-width="1.2"/>
        </svg>`
      },
      {
        id: "smartphone",
        name: "Smartphone",
        prefix: "Phone",
        model: "NS-PHN01",
        category: "end",
        interfaces: ["Wireless0", "Cellular0"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <rect x="17" y="4" width="14" height="28" rx="2.5" fill="#17243A"/>
          <rect x="19" y="7" width="10" height="20" rx="1" fill="#EAF3FF"/>
          <circle cx="24" cy="29.5" r="1.1" fill="#94A3B8"/>
        </svg>`
      },
      {
        id: "tablet",
        name: "Tablet",
        prefix: "Tablet",
        model: "NS-TAB01",
        category: "end",
        interfaces: ["Wireless0"],
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <rect x="13" y="4" width="22" height="28" rx="2.5" fill="#17243A"/>
          <rect x="15.5" y="7" width="17" height="21" rx="1" fill="#EAF3FF"/>
          <circle cx="24" cy="29.8" r="1.1" fill="#94A3B8"/>
        </svg>`
      }
    ],
    connections: [
      {
        id: "auto-connect",
        name: "Auto-Connect",
        model: "Smart Cable",
        category: "connections",
        stroke: "#D97706",
        dash: "",
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <path d="M27 4L13 20h10l-2 12 14-16H25l2-12z" fill="#F59E0B" stroke="#17243A" stroke-width="1.3" stroke-linejoin="round"/>
        </svg>`
      },
      {
        id: "straight-through",
        name: "Copper Straight",
        model: "UTP Cat6",
        category: "connections",
        stroke: "#17243A",
        dash: "",
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <line x1="6" y1="28" x2="42" y2="8" stroke="#17243A" stroke-width="2.6" stroke-linecap="round"/>
          <circle cx="6" cy="28" r="2.5" fill="#2878D0"/>
          <circle cx="42" cy="8" r="2.5" fill="#2878D0"/>
        </svg>`
      },
      {
        id: "cross-over",
        name: "Copper Cross-Over",
        model: "UTP X-Over",
        category: "connections",
        stroke: "#17243A",
        dash: "6 4",
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <line x1="6" y1="28" x2="42" y2="8" stroke="#17243A" stroke-width="2.6" stroke-dasharray="5 4" stroke-linecap="round"/>
        </svg>`
      },
      {
        id: "fiber",
        name: "Fiber Optic",
        model: "SMF-LC",
        category: "connections",
        stroke: "#D97706",
        dash: "",
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <line x1="6" y1="28" x2="42" y2="8" stroke="#D97706" stroke-width="2.8" stroke-linecap="round"/>
        </svg>`
      },
      {
        id: "serial-dce",
        name: "Serial DCE",
        model: "V.35 Clock",
        category: "connections",
        stroke: "#DC2626",
        dash: "",
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <path d="M6 27L22 15L26 21L42 9" stroke="#DC2626" stroke-width="2.4" fill="none" stroke-linecap="round"/>
        </svg>`
      },
      {
        id: "serial-dte",
        name: "Serial DTE",
        model: "V.35 Data",
        category: "connections",
        stroke: "#991B1B",
        dash: "5 3",
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <path d="M6 27L22 15L26 21L42 9" stroke="#991B1B" stroke-width="2.4" stroke-dasharray="4 3" fill="none" stroke-linecap="round"/>
        </svg>`
      },
      {
        id: "console",
        name: "Console Cable",
        model: "Rollover RJ45",
        category: "connections",
        stroke: "#2878D0",
        dash: "",
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <path d="M6 26C16 26 20 10 42 10" stroke="#2878D0" stroke-width="2.6" fill="none" stroke-linecap="round"/>
        </svg>`
      },
      {
        id: "wireless",
        name: "Wireless Link",
        model: "802.11ax",
        category: "connections",
        stroke: "#16A34A",
        dash: "3 4",
        svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 36" width="44" height="34">
          <path d="M12 22C18 14 30 14 36 22M17 26C21 21 27 21 31 26" stroke="#16A34A" stroke-width="2.2" fill="none" stroke-linecap="round"/>
          <circle cx="24" cy="29" r="2" fill="#16A34A"/>
        </svg>`
      }
    ],

    findDeviceSpec(typeId) {
      return (
        this.network.find((d) => d.id === typeId) ||
        this.end.find((d) => d.id === typeId) ||
        null
      );
    },

    findCableSpec(cableId) {
      return this.connections.find((c) => c.id === cableId) || null;
    }
  };

  /* ========================================================================
     3. DEVICE FACTORY & DATA MODEL
     ======================================================================== */
  NetSim.DeviceFactory = {
    seq: 1,

    generateMac() {
      const hex = () => Math.floor(Math.random() * 256).toString(16).padStart(2, "0").toUpperCase();
      return `00D0.${hex()}${hex()}.${hex()}${hex()}`;
    },

    nextLabel(typeId, prefix) {
      const count = NetSim.State.counters[typeId] || 0;
      NetSim.State.counters[typeId] = count + 1;
      return `${prefix}${count}`;
    },

    snapCoord(val) {
      if (!NetSim.State.ui.snapToGrid) return Math.round(val);
      const grid = NetSim.State.ui.gridSize || 24;
      return Math.round(val / grid) * grid;
    },

    inferPortMedium(ifName) {
      const n = ifName.toLowerCase();
      if (n.startsWith("con") || n === "rs232") return "console";
      if (n.startsWith("ser")) return "serial";
      if (n.startsWith("wlan") || n.startsWith("wireless") || n.startsWith("radio") || n.startsWith("cell")) {
        return "wireless";
      }
      return "ethernet";
    },

    createDevice(typeId, x, y, customName = null) {
      const spec = NetSim.DeviceCatalog.findDeviceSpec(typeId);
      if (!spec) {
        throw new Error(`Tipe perangkat tidak dikenal: ${typeId}`);
      }

      const uid = `dev_${Date.now().toString(36)}_${this.seq++}`;
      const label = customName || this.nextLabel(typeId, spec.prefix);
      const isRouterLike = typeId === "router" || typeId === "firewall";

      const interfaces = spec.interfaces.map((ifName) => ({
        name: ifName,
        medium: this.inferPortMedium(ifName),
        mac: this.generateMac(),
        ip: "",
        mask: "",
        adminUp: !isRouterLike,
        linkUp: false,
        connectedTo: null,
        switchportMode: typeId === "switch" ? "access" : null,
        accessVlan: typeId === "switch" ? 1 : null,
        trunkVlans: typeId === "switch" ? [1] : null
      }));

      return {
        id: uid,
        type: typeId,
        category: spec.category,
        model: spec.model,
        name: label,
        hostname: label.replace(/\s+/g, "-"),
        x: this.snapCoord(x),
        y: this.snapCoord(y),
        status: "online",
        interfaces,
        config: {
          mode: "static",
          gateway: "",
          dns: "",
          staticRoutes: [],
          vlans: [{ id: 1, name: "default", status: "active" }],
          arpTable: [],
          macTable: [],
          cliHistory: [],
          services: {
            dhcp: { enabled: false, poolName: "LAN_POOL", startIp: "192.168.1.10", mask: "255.255.255.0", gateway: "192.168.1.1", dns: "8.8.8.8", maxUsers: 50, nextOffset: 0 },
            dns: { enabled: false, records: [{ host: "server.local", ip: "192.168.1.100" }] },
            http: { enabled: typeId === "server", title: "NETSIM YANZ Web Server" },
            ftp: { enabled: false, users: [{ user: "admin", pass: "cisco" }] }
          }
        }
      };
    }
  };

  /* ========================================================================
     4. NETWORK SERVICES (IP, DHCP, ARP, MAC, VLAN & STATIC ROUTING)
     ======================================================================== */
  NetSim.NetworkServices = {
    getPrimaryIp(dev) {
      if (!dev || !Array.isArray(dev.interfaces)) return "";
      const iface = dev.interfaces.find((i) => i.ip && i.ip.trim() !== "");
      return iface ? iface.ip.trim() : "";
    },

    getPrimaryMask(dev) {
      if (!dev || !Array.isArray(dev.interfaces)) return "255.255.255.0";
      const iface = dev.interfaces.find((i) => i.ip && i.ip.trim() !== "");
      return (iface && iface.mask) || "255.255.255.0";
    },

    resolveHostname(hostnameOrIp, resolverDev = null) {
      const target = String(hostnameOrIp || "").trim();
      if (ipToInt(target) !== null) return target;

      const lower = target.toLowerCase();
      const dnsServers = NetSim.State.devices.filter((d) => d.config && d.config.services && d.config.services.dns && d.config.services.dns.enabled);
      for (let i = 0; i < dnsServers.length; i++) {
        const recs = dnsServers[i].config.services.dns.records || [];
        const found = recs.find((r) => String(r.host || "").toLowerCase() === lower);
        if (found && ipToInt(found.ip) !== null) return found.ip.trim();
      }

      const byName = NetSim.State.devices.find(
        (d) => d.name.toLowerCase() === lower || (d.hostname && d.hostname.toLowerCase() === lower)
      );
      if (byName) {
        const ip = this.getPrimaryIp(byName);
        if (ip) return ip;
      }

      if (resolverDev && resolverDev.config && resolverDev.config.dns) {
        const dnsDev = NetSim.State.devices.find((d) => this.getPrimaryIp(d) === resolverDev.config.dns.trim());
        if (dnsDev && dnsDev.config.services && dnsDev.config.services.dns) {
          const recs = dnsDev.config.services.dns.records || [];
          const found = recs.find((r) => String(r.host || "").toLowerCase() === lower);
          if (found && ipToInt(found.ip) !== null) return found.ip.trim();
        }
      }

      return null;
    },

    requestDhcp(devId) {
      const dev = NetSim.State.devices.find((d) => d.id === devId);
      if (!dev) return { ok: false, msg: "Perangkat tidak ditemukan." };

      const iface = dev.interfaces.find((i) => i.medium !== "console" && i.connectedTo && i.adminUp && i.linkUp);
      if (!iface) {
        return { ok: false, msg: "Tidak ada port aktif (Link UP) yang terhubung ke jaringan." };
      }

      // Cari server/router DHCP yang bisa dijangkau lewat link aktif
      const visited = new Set([dev.id]);
      const queue = [dev.id];
      let dhcpProvider = null;

      while (queue.length > 0) {
        const currId = queue.shift();
        const currDev = NetSim.State.devices.find((d) => d.id === currId);
        if (!currDev) continue;

        const dhcpCfg = currDev.config && currDev.config.services && currDev.config.services.dhcp;
        if (dhcpCfg && dhcpCfg.enabled && ipToInt(dhcpCfg.startIp) !== null) {
          dhcpProvider = currDev;
          break;
        }

        NetSim.State.connections.forEach((link) => {
          if (link.status !== "up") return;
          const nextId = link.fromDeviceId === currId ? link.toDeviceId : link.toDeviceId === currId ? link.fromDeviceId : null;
          if (nextId && !visited.has(nextId)) {
            visited.add(nextId);
            queue.push(nextId);
          }
        });
      }

      if (!dhcpProvider) {
        return { ok: false, msg: "Tidak ada DHCP Server/Router aktif yang terjangkau pada topologi." };
      }

      const pool = dhcpProvider.config.services.dhcp;
      const startInt = ipToInt(pool.startIp);
      const maskStr = pool.mask || "255.255.255.0";
      const offset = Number(pool.nextOffset || 0);
      const leasedIp = intToIp((startInt + offset) >>> 0);
      pool.nextOffset = offset + 1;

      iface.ip = leasedIp;
      iface.mask = maskStr;
      dev.config.mode = "dhcp";
      if (pool.gateway) dev.config.gateway = pool.gateway;
      if (pool.dns) dev.config.dns = pool.dns;
      NetSim.State.project.dirty = true;

      return {
        ok: true,
        msg: `DHCP Lease dari ${dhcpProvider.name}: IP ${leasedIp} / ${maskStr}`
      };
    },

    recordArp(dev, ip, mac, ifaceName) {
      if (!dev || !ip || !mac) return;
      dev.config.arpTable = dev.config.arpTable || [];
      const existing = dev.config.arpTable.find((e) => e.ip === ip);
      if (existing) {
        existing.mac = mac;
        existing.interfaceName = ifaceName || existing.interfaceName;
      } else {
        dev.config.arpTable.push({ ip, mac, interfaceName: ifaceName || "" });
      }
    },

    recordMac(switchDev, mac, portName, vlanId = 1) {
      if (!switchDev || switchDev.type !== "switch" || !mac || !portName) return;
      switchDev.config.macTable = switchDev.config.macTable || [];
      const existing = switchDev.config.macTable.find((e) => e.mac === mac);
      if (existing) {
        existing.port = portName;
        existing.vlan = vlanId;
      } else {
        switchDev.config.macTable.push({ mac, port: portName, vlan: vlanId });
      }
    }
  };

  /* ========================================================================
     5. CABLE & CONNECTION ENGINE (PHASE 3 CORE)
     ======================================================================== */
  NetSim.Connections = {
    seq: 1,

    armCable(cableId) {
      const spec = NetSim.DeviceCatalog.findCableSpec(cableId);
      if (!spec) return;

      NetSim.Workspace.disarmPlacement();
      NetSim.Workspace.clearSelection();
      NetSim.State.ui.armedCableType = cableId;
      NetSim.State.ui.pendingLink = null;
      NetSim.UI.setActiveTool("select");

      const banner = document.getElementById("placement-banner");
      const textEl = document.getElementById("placement-banner-text");
      const stage = document.getElementById("canvas-stage");

      if (textEl) textEl.textContent = `Kabel [${spec.name}]: Tap perangkat SUMBER`;
      if (banner) banner.hidden = false;
      if (stage) stage.classList.add("cursor-crosshair");

      document.querySelectorAll(".device-card").forEach((c) => {
        c.classList.toggle("selected", c.dataset.catalogId === cableId);
      });
    },

    disarmCable() {
      NetSim.State.ui.armedCableType = null;
      NetSim.State.ui.pendingLink = null;
      this.removePreviewLine();

      const banner = document.getElementById("placement-banner");
      const stage = document.getElementById("canvas-stage");
      if (banner && !NetSim.State.ui.armedDeviceType && NetSim.State.ui.activeTool !== "simple-pdu" && NetSim.State.ui.activeTool !== "note") {
        banner.hidden = true;
      }
      if (stage && NetSim.State.ui.activeTool === "select" && !NetSim.State.ui.armedDeviceType) {
        stage.classList.remove("cursor-crosshair");
      }

      document.querySelectorAll(".ws-device-node.cable-source").forEach((n) => n.classList.remove("cable-source"));
      document.querySelectorAll(".device-card[data-category='connections']").forEach((c) => c.classList.remove("selected"));
    },

    isPortCompatibleWithCable(iface, cableId) {
      if (cableId === "auto-connect") return true;
      if (cableId === "console") return iface.medium === "console";
      if (cableId === "serial-dce" || cableId === "serial-dte") return iface.medium === "serial";
      if (cableId === "wireless") return iface.medium === "wireless";
      if (cableId === "straight-through" || cableId === "cross-over" || cableId === "fiber") {
        return iface.medium === "ethernet";
      }
      return false;
    },

    resolveAutoCable(devA, ifaceA, devB, ifaceB) {
      if (ifaceA.medium === "console" || ifaceB.medium === "console") return "console";
      if (ifaceA.medium === "serial" || ifaceB.medium === "serial") return "serial-dce";
      if (ifaceA.medium === "wireless" || ifaceB.medium === "wireless") return "wireless";

      const switchLike = new Set(["switch", "hub", "access-point"]);
      const aIsSwitch = switchLike.has(devA.type);
      const bIsSwitch = switchLike.has(devB.type);
      return aIsSwitch !== bIsSwitch ? "straight-through" : "cross-over";
    },

    pickBestFreeInterface(device, cableId) {
      const freeIfaces = device.interfaces.filter((i) => !i.connectedTo && this.isPortCompatibleWithCable(i, cableId));
      if (freeIfaces.length === 0) return null;

      if (cableId === "auto-connect") {
        return (
          freeIfaces.find((i) => i.medium === "ethernet") ||
          freeIfaces.find((i) => i.medium === "wireless") ||
          freeIfaces.find((i) => i.medium === "serial") ||
          freeIfaces[0]
        );
      }
      return freeIfaces[0];
    },

    handleDeviceTap(deviceId) {
      const cableType = NetSim.State.ui.armedCableType;
      const pending = NetSim.State.ui.pendingLink;
      const device = NetSim.State.devices.find((d) => d.id === deviceId);
      if (!cableType || !device) return;

      if (!pending) {
        if (cableType === "auto-connect") {
          const bestIf = this.pickBestFreeInterface(device, "auto-connect");
          if (!bestIf) {
            NetSim.Notify.show(`${device.name} tidak memiliki port kosong yang tersedia.`, "warning", 2200);
            return;
          }
          this.lockSourcePort(cableType, device.id, bestIf.name);
        } else {
          this.openPortPickerModal(device, cableType, (chosenPortName) => {
            this.lockSourcePort(cableType, device.id, chosenPortName);
          });
        }
        return;
      }

      if (pending.fromDeviceId === device.id) {
        NetSim.Notify.show("Pilih perangkat tujuan yang berbeda dari perangkat sumber.", "warning", 2000);
        return;
      }

      const srcDevice = NetSim.State.devices.find((d) => d.id === pending.fromDeviceId);
      const srcIface = srcDevice ? srcDevice.interfaces.find((i) => i.name === pending.fromPort) : null;
      if (!srcDevice || !srcIface) {
        this.disarmCable();
        return;
      }

      if (cableType === "auto-connect") {
        const matchingFree = device.interfaces.find(
          (i) => !i.connectedTo && i.medium === srcIface.medium
        );
        if (!matchingFree) {
          NetSim.Notify.show(
            `${device.name} tidak memiliki port kosong bertipe ${srcIface.medium.toUpperCase()}.`,
            "warning",
            2400
          );
          return;
        }
        const resolvedType = this.resolveAutoCable(srcDevice, srcIface, device, matchingFree);
        const link = this.createLink(resolvedType, srcDevice.id, srcIface.name, device.id, matchingFree.name);
        if (link) {
          this.disarmCable();
          NetSim.Notify.show(
            `Terhubung: ${srcDevice.name} (${srcIface.name}) ↔ ${device.name} (${matchingFree.name})`,
            "success",
            2400
          );
        }
      } else {
        this.openPortPickerModal(device, cableType, (chosenDstPort) => {
          const link = this.createLink(cableType, srcDevice.id, srcIface.name, device.id, chosenDstPort);
          if (link) {
            this.disarmCable();
            NetSim.Notify.show(
              `Terhubung: ${srcDevice.name} (${srcIface.name}) ↔ ${device.name} (${chosenDstPort})`,
              "success",
              2400
            );
          }
        });
      }
    },

    lockSourcePort(cableType, deviceId, portName) {
      const dev = NetSim.State.devices.find((d) => d.id === deviceId);
      if (!dev) return;

      NetSim.State.ui.pendingLink = {
        cableType,
        fromDeviceId: deviceId,
        fromPort: portName
      };

      document.querySelectorAll(".ws-device-node").forEach((n) => {
        n.classList.toggle("cable-source", n.dataset.deviceId === deviceId);
      });

      const textEl = document.getElementById("placement-banner-text");
      if (textEl) {
        textEl.textContent = `Dari ${dev.name} [${portName}] → Tap perangkat TUJUAN`;
      }
      this.updatePreviewLine(dev.x, dev.y);
    },

    openPortPickerModal(device, cableType, onSelectPort) {
      const spec = NetSim.DeviceCatalog.findCableSpec(cableType);
      const buttonsHTML = device.interfaces
        .map((iface) => {
          const compatible = this.isPortCompatibleWithCable(iface, cableType);
          const busy = Boolean(iface.connectedTo);
          const disabled = !compatible || busy;

          let statusText = iface.adminUp ? "Available (UP)" : "Available (Admin Down)";
          if (busy) statusText = "In Use";
          else if (!compatible) statusText = `Incompatible (${iface.medium})`;

          return `
            <button type="button" class="port-pick-btn" data-pick-port="${escapeHtml(iface.name)}" ${disabled ? "disabled" : ""}>
              <div>
                <strong>${escapeHtml(iface.name)}</strong>
                <div style="font-size:11px;color:#5C6C84;">Medium: ${iface.medium.toUpperCase()} • MAC: ${iface.mac}</div>
              </div>
              <span style="font-size:11px;font-weight:700;color:${disabled ? "#94A3B8" : "#2878D0"};">${statusText}</span>
            </button>
          `;
        })
        .join("");

      NetSim.Modal.open({
        title: `Pilih Port pada ${device.name} — ${spec ? spec.name : cableType}`,
        bodyHTML: `<div class="port-pick-list">${buttonsHTML}</div>`,
        footerButtons: [
          { label: "Batal", variant: "btn-ghost", onClick: () => NetSim.Modal.close() }
        ]
      });

      document.querySelectorAll("[data-pick-port]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const portName = btn.dataset.pickPort;
          NetSim.Modal.close();
          onSelectPort(portName);
        });
      });
    },

    updatePreviewLine(cursorWsX, cursorWsY) {
      const pending = NetSim.State.ui.pendingLink;
      const layer = document.getElementById("layer-connections");
      if (!pending || !layer) return;

      const srcDev = NetSim.State.devices.find((d) => d.id === pending.fromDeviceId);
      if (!srcDev) return;

      const svgNS = "http://www.w3.org/2000/svg";
      let line = document.getElementById("pending-cable-line");
      if (!line) {
        line = document.createElementNS(svgNS, "line");
        line.setAttribute("id", "pending-cable-line");
        line.setAttribute("stroke", "#2878D0");
        line.setAttribute("stroke-width", "2.2");
        line.setAttribute("stroke-dasharray", "6 4");
        line.setAttribute("pointer-events", "none");
        layer.appendChild(line);
      }

      line.setAttribute("x1", String(srcDev.x));
      line.setAttribute("y1", String(srcDev.y));
      line.setAttribute("x2", String(cursorWsX));
      line.setAttribute("y2", String(cursorWsY));
    },

    removePreviewLine() {
      const line = document.getElementById("pending-cable-line");
      if (line) line.remove();
    },

    createLink(cableType, fromDeviceId, fromPort, toDeviceId, toPort, opts = {}) {
      if (fromDeviceId === toDeviceId) return null;

      const devA = NetSim.State.devices.find((d) => d.id === fromDeviceId);
      const devB = NetSim.State.devices.find((d) => d.id === toDeviceId);
      if (!devA || !devB) return null;

      const ifaceA = devA.interfaces.find((i) => i.name === fromPort);
      const ifaceB = devB.interfaces.find((i) => i.name === toPort);
      if (!ifaceA || !ifaceB) return null;

      if (ifaceA.connectedTo || ifaceB.connectedTo) {
        NetSim.Notify.show("Salah satu port sudah terpakai.", "warning", 2000);
        return null;
      }

      if (!opts.skipHistory) NetSim.History.push();

      const linkId = `link_${Date.now().toString(36)}_${this.seq++}`;
      const link = {
        id: linkId,
        type: cableType,
        fromDeviceId,
        fromPort,
        toDeviceId,
        toPort,
        status: "up"
      };

      ifaceA.connectedTo = { linkId, deviceId: toDeviceId, port: toPort };
      ifaceB.connectedTo = { linkId, deviceId: fromDeviceId, port: fromPort };

      this.evaluateLinkStatus(link);
      NetSim.State.connections.push(link);
      NetSim.State.project.dirty = true;

      this.renderAll();
      NetSim.Workspace.renderAll();
      NetSim.UI.syncStatusBar();
      this.syncLinksSummaryPanel();
      return link;
    },

    evaluateLinkStatus(link) {
      const devA = NetSim.State.devices.find((d) => d.id === link.fromDeviceId);
      const devB = NetSim.State.devices.find((d) => d.id === link.toDeviceId);
      if (!devA || !devB) {
        link.status = "down";
        return "down";
      }

      const ifaceA = devA.interfaces.find((i) => i.name === link.fromPort);
      const ifaceB = devB.interfaces.find((i) => i.name === link.toPort);
      if (!ifaceA || !ifaceB) {
        link.status = "down";
        return "down";
      }

      const isUp = Boolean(ifaceA.adminUp && ifaceB.adminUp);
      link.status = isUp ? "up" : "down";
      ifaceA.linkUp = isUp;
      ifaceB.linkUp = isUp;
      return link.status;
    },

    recalculateAllLinks() {
      NetSim.State.connections.forEach((link) => this.evaluateLinkStatus(link));
      this.renderAll();
      this.syncLinksSummaryPanel();
    },

    deleteLink(linkId, opts = {}) {
      const link = NetSim.State.connections.find((c) => c.id === linkId);
      if (!link) return;

      if (!opts.skipHistory) NetSim.History.push();

      const devA = NetSim.State.devices.find((d) => d.id === link.fromDeviceId);
      const devB = NetSim.State.devices.find((d) => d.id === link.toDeviceId);

      if (devA) {
        const ifaceA = devA.interfaces.find((i) => i.name === link.fromPort);
        if (ifaceA) {
          ifaceA.connectedTo = null;
          ifaceA.linkUp = false;
        }
      }
      if (devB) {
        const ifaceB = devB.interfaces.find((i) => i.name === link.toPort);
        if (ifaceB) {
          ifaceB.connectedTo = null;
          ifaceB.linkUp = false;
        }
      }

      NetSim.State.connections = NetSim.State.connections.filter((c) => c.id !== linkId);
      NetSim.State.project.dirty = true;
      this.renderAll();
      NetSim.Workspace.renderAll();
      NetSim.UI.syncStatusBar();
      this.syncLinksSummaryPanel();
    },

    clearAllLinks() {
      if (NetSim.State.connections.length === 0) return;
      NetSim.History.push();
      const ids = NetSim.State.connections.map((c) => c.id);
      ids.forEach((id) => this.deleteLink(id, { skipHistory: true }));
      NetSim.Notify.show("Semua kabel dilepas.", "info", 1800);
    },

    openLinkInspector(linkId) {
      const link = NetSim.State.connections.find((c) => c.id === linkId);
      if (!link) return;

      const devA = NetSim.State.devices.find((d) => d.id === link.fromDeviceId);
      const devB = NetSim.State.devices.find((d) => d.id === link.toDeviceId);
      const spec = NetSim.DeviceCatalog.findCableSpec(link.type);
      const isUp = link.status === "up";

      NetSim.Modal.open({
        title: `Connection Inspector — ${spec ? spec.name : link.type}`,
        bodyHTML: `
          <div class="prop-grid">
            <div class="prop-box"><span>Cable Media</span><strong>${escapeHtml(spec ? `${spec.name} (${spec.model})` : link.type)}</strong></div>
            <div class="prop-box"><span>Physical Link Status</span><strong style="color:${isUp ? "#16A34A" : "#DC2626"};">${isUp ? "● UP (Active)" : "● DOWN (Port Shutdown)"}</strong></div>
            <div class="prop-box"><span>Endpoint A</span><strong>${escapeHtml(devA ? devA.name : "?")} : ${escapeHtml(link.fromPort)}</strong></div>
            <div class="prop-box"><span>Endpoint B</span><strong>${escapeHtml(devB ? devB.name : "?")} : ${escapeHtml(link.toPort)}</strong></div>
          </div>
          ${
            !isUp
              ? `<p style="color:#B91C1C;font-size:12px;">Salah satu port dalam keadaan <strong>Admin Down</strong> (umum pada Router baru). Buka <em>Config / Ports</em> perangkat terkait untuk mengaktifkan port.</p>`
              : `<p style="color:#15803D;font-size:12px;">Link Layer-1 aktif dan siap meneruskan frame Ethernet / paket IP.</p>`
          }
        `,
        footerButtons: [
          {
            label: "Putuskan Kabel",
            variant: "btn-danger",
            onClick: () => {
              this.deleteLink(link.id);
              NetSim.Modal.close();
              NetSim.Notify.show("Kabel diputuskan.", "info", 1600);
            }
          },
          { label: "Tutup", variant: "btn-primary", onClick: () => NetSim.Modal.close() }
        ]
      });
    },

    syncLinksSummaryPanel() {
      const container = document.getElementById("sim-links-summary");
      if (!container) return;

      if (NetSim.State.connections.length === 0) {
        container.innerHTML = "Belum ada kabel terpasang.";
        return;
      }

      const rows = NetSim.State.connections
        .map((link) => {
          const devA = NetSim.State.devices.find((d) => d.id === link.fromDeviceId);
          const devB = NetSim.State.devices.find((d) => d.id === link.toDeviceId);
          const up = link.status === "up";
          return `
            <div style="padding:6px;border-bottom:1px solid #DCE2EA;font-size:11.5px;">
              <div style="display:flex;justify-content:space-between;font-weight:700;">
                <span>${escapeHtml(devA ? devA.name : "?")} ↔ ${escapeHtml(devB ? devB.name : "?")}</span>
                <span style="color:${up ? "#16A34A" : "#DC2626"};">${up ? "UP" : "DOWN"}</span>
              </div>
              <div style="color:#5C6C84;font-size:10.5px;">${escapeHtml(link.fromPort)} — ${escapeHtml(link.toPort)} (${escapeHtml(link.type)})</div>
            </div>
          `;
        })
        .join("");

      container.innerHTML = rows;
    },

    renderAll() {
      const layer = document.getElementById("layer-connections");
      if (!layer) return;

      const svgNS = "http://www.w3.org/2000/svg";
      const showPorts = NetSim.State.ui.showPortLabels;
      layer.innerHTML = "";

      const pairCounts = new Map();
      const pairIndices = new Map();
      NetSim.State.connections.forEach((link) => {
        const key = [link.fromDeviceId, link.toDeviceId].sort().join("::");
        pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
      });

      NetSim.State.connections.forEach((link) => {
        const devA = NetSim.State.devices.find((d) => d.id === link.fromDeviceId);
        const devB = NetSim.State.devices.find((d) => d.id === link.toDeviceId);
        if (!devA || !devB) return;

        this.evaluateLinkStatus(link);
        const spec = NetSim.DeviceCatalog.findCableSpec(link.type) || { stroke: "#17243A", dash: "" };

        const pairKey = [link.fromDeviceId, link.toDeviceId].sort().join("::");
        const totalInPair = pairCounts.get(pairKey) || 1;
        const idxInPair = pairIndices.get(pairKey) || 0;
        pairIndices.set(pairKey, idxInPair + 1);

        const dx = devB.x - devA.x;
        const dy = devB.y - devA.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;

        const perpShift = totalInPair > 1 ? (idxInPair - (totalInPair - 1) / 2) * 12 : 0;
        const nx = -uy * perpShift;
        const ny = ux * perpShift;

        const x1 = devA.x + nx;
        const y1 = devA.y + ny;
        const x2 = devB.x + nx;
        const y2 = devB.y + ny;

        const g = document.createElementNS(svgNS, "g");
        g.setAttribute("class", "ws-cable-group");
        g.dataset.linkId = link.id;

        const hitLine = document.createElementNS(svgNS, "line");
        hitLine.setAttribute("class", "ws-cable-hit");
        hitLine.setAttribute("x1", String(x1));
        hitLine.setAttribute("y1", String(y1));
        hitLine.setAttribute("x2", String(x2));
        hitLine.setAttribute("y2", String(y2));
        g.appendChild(hitLine);

        const line = document.createElementNS(svgNS, "line");
        line.setAttribute("class", "ws-cable-line");
        line.setAttribute("x1", String(x1));
        line.setAttribute("y1", String(y1));
        line.setAttribute("x2", String(x2));
        line.setAttribute("y2", String(y2));
        line.setAttribute("stroke", spec.stroke);
        line.setAttribute("stroke-width", "2.4");
        line.setAttribute("stroke-linecap", "round");
        if (spec.dash) line.setAttribute("stroke-dasharray", spec.dash);
        g.appendChild(line);

        const offset = Math.min(34, dist * 0.28);
        const p1x = x1 + ux * offset;
        const p1y = y1 + uy * offset;
        const p2x = x2 - ux * offset;
        const p2y = y2 - uy * offset;

        const statusColor = link.status === "up" ? "#16A34A" : "#DC2626";

        [
          { x: p1x, y: p1y, label: link.fromPort },
          { x: p2x, y: p2y, label: link.toPort }
        ].forEach((pt) => {
          const dot = document.createElementNS(svgNS, "circle");
          dot.setAttribute("cx", String(pt.x));
          dot.setAttribute("cy", String(pt.y));
          dot.setAttribute("r", "4");
          dot.setAttribute("fill", statusColor);
          dot.setAttribute("stroke", "#FFFFFF");
          dot.setAttribute("stroke-width", "1.3");
          g.appendChild(dot);

          if (showPorts && dist > 75) {
            const txt = document.createElementNS(svgNS, "text");
            txt.setAttribute("class", "ws-port-badge");
            txt.setAttribute("x", String(pt.x));
            txt.setAttribute("y", String(pt.y - 7));
            txt.setAttribute("text-anchor", "middle");
            txt.textContent = pt.label;
            g.appendChild(txt);
          }
        });

        g.addEventListener("pointerdown", (e) => {
          if (NetSim.Workspace.shouldBypassNodeEvents()) return;
          e.stopPropagation();
          if (NetSim.State.ui.activeTool === "delete") {
            this.deleteLink(link.id);
            NetSim.Notify.show("Kabel dihapus.", "info", 1500);
          } else {
            this.openLinkInspector(link.id);
          }
        });

        layer.appendChild(g);
      });
    }
  };

  /* ========================================================================
     6. SIMULATION ENGINE (IP/SUBNET/GATEWAY/VLAN/ARP/MAC/ICMP & STEP TRACE)
     ======================================================================== */
  NetSim.Simulation = {
    seq: 1,

    handleDeviceTapForPdu(deviceId) {
      const dev = NetSim.State.devices.find((d) => d.id === deviceId);
      if (!dev) return;

      const srcId = NetSim.State.ui.pendingPduFromId;
      const banner = document.getElementById("placement-banner");
      const textEl = document.getElementById("placement-banner-text");

      if (!srcId) {
        NetSim.State.ui.pendingPduFromId = dev.id;
        document.querySelectorAll(".ws-device-node").forEach((n) => {
          n.classList.toggle("cable-source", n.dataset.deviceId === dev.id);
        });
        if (textEl) textEl.textContent = `PDU dari ${dev.name} → Tap perangkat TUJUAN`;
        if (banner) banner.hidden = false;
        return;
      }

      if (srcId === dev.id) {
        NetSim.Notify.show("Pilih perangkat tujuan yang berbeda untuk mengirim PDU.", "warning", 1800);
        return;
      }

      this.sendSimplePdu(srcId, dev.id);
      this.resetPendingPdu();
    },

    resetPendingPdu() {
      NetSim.State.ui.pendingPduFromId = null;
      document.querySelectorAll(".ws-device-node.cable-source").forEach((n) => n.classList.remove("cable-source"));
      const banner = document.getElementById("placement-banner");
      const textEl = document.getElementById("placement-banner-text");
      if (NetSim.State.ui.activeTool === "simple-pdu") {
        if (textEl) textEl.textContent = "Simple PDU: Tap perangkat SUMBER";
        if (banner) banner.hidden = false;
      } else if (banner && !NetSim.State.ui.armedDeviceType && !NetSim.State.ui.armedCableType && NetSim.State.ui.activeTool !== "note") {
        banner.hidden = true;
      }
    },

    canForwardAcrossLink(link, currDev, nextDev, vlanCtx = null) {
      if (link.status !== "up") return false;
      const ifCurr = currDev.interfaces.find(
        (i) => i.name === (link.fromDeviceId === currDev.id ? link.fromPort : link.toPort)
      );
      const ifNext = nextDev.interfaces.find(
        (i) => i.name === (link.fromDeviceId === nextDev.id ? link.fromPort : link.toPort)
      );
      if (!ifCurr || !ifNext || !ifCurr.adminUp || !ifNext.adminUp) return false;

      if (currDev.type === "switch") {
        const vId = vlanCtx || 1;
        if (ifCurr.switchportMode === "trunk") {
          const allowed = Array.isArray(ifCurr.trunkVlans) ? ifCurr.trunkVlans : [1];
          if (!allowed.includes(vId)) return false;
        } else {
          const acc = Number(ifCurr.accessVlan || 1);
          if (acc !== vId) return false;
        }
      }

      if (nextDev.type === "switch") {
        const vId = vlanCtx || 1;
        if (ifNext.switchportMode === "trunk") {
          const allowed = Array.isArray(ifNext.trunkVlans) ? ifNext.trunkVlans : [1];
          if (!allowed.includes(vId)) return false;
        } else {
          const acc = Number(ifNext.accessVlan || 1);
          if (acc !== vId) return false;
        }
      }

      return true;
    },

    findActivePath(srcId, dstId, vlanCtx = null) {
      const queue = [[srcId]];
      const visited = new Set([srcId]);

      while (queue.length > 0) {
        const path = queue.shift();
        const currId = path[path.length - 1];
        if (currId === dstId) return path;

        const currDev = NetSim.State.devices.find((d) => d.id === currId);
        if (!currDev) continue;

        NetSim.State.connections.forEach((link) => {
          NetSim.Connections.evaluateLinkStatus(link);
          const nextId = link.fromDeviceId === currId ? link.toDeviceId : link.toDeviceId === currId ? link.fromDeviceId : null;
          if (!nextId || visited.has(nextId)) return;

          const nextDev = NetSim.State.devices.find((d) => d.id === nextId);
          if (!nextDev) return;

          if (this.canForwardAcrossLink(link, currDev, nextDev, vlanCtx)) {
            visited.add(nextId);
            queue.push([...path, nextId]);
          }
        });
      }
      return null;
    },

    evaluateIpReachability(srcDev, dstDev, path) {
      const srcIp = NetSim.NetworkServices.getPrimaryIp(srcDev);
      const dstIp = NetSim.NetworkServices.getPrimaryIp(dstDev);
      if (!srcIp || !dstIp) {
        return { ok: true, reason: `Layer-2 Reachable (${path.length - 1} hop) — IP opsional belum diset` };
      }

      const srcMask = NetSim.NetworkServices.getPrimaryMask(srcDev);
      const dstMask = NetSim.NetworkServices.getPrimaryMask(dstDev);
      const local = sameSubnet(srcIp, srcMask, dstIp, dstMask);

      if (local) {
        return { ok: true, reason: `ICMP Echo Reply (${srcIp} ↔ ${dstIp}, ${path.length - 1} hop)` };
      }

      const gwIp = (srcDev.config && srcDev.config.gateway) ? srcDev.config.gateway.trim() : "";
      const hasRouterOnPath = path.some((id) => {
        const d = NetSim.State.devices.find((x) => x.id === id);
        return d && (d.type === "router" || d.type === "firewall");
      });

      if (!hasRouterOnPath) {
        return { ok: false, reason: `Beda subnet (${srcIp} vs ${dstIp}) tanpa Router/Gateway` };
      }
      if (!gwIp) {
        return { ok: false, reason: `Default Gateway belum dikonfigurasi pada ${srcDev.name}` };
      }

      return { ok: true, reason: `Routed ICMP Reply via GW ${gwIp} (${srcIp} → ${dstIp}, ${path.length - 1} hop)` };
    },

    updateTablesAlongPath(srcDev, dstDev, path) {
      const srcIp = NetSim.NetworkServices.getPrimaryIp(srcDev);
      const dstIp = NetSim.NetworkServices.getPrimaryIp(dstDev);
      const srcIf = srcDev.interfaces[0];
      const dstIf = dstDev.interfaces[0];

      if (srcIf && dstIp) {
        NetSim.NetworkServices.recordArp(srcDev, dstIp, dstIf ? dstIf.mac : "00D0.0000.0001", srcIf.name);
      }
      if (dstIf && srcIp) {
        NetSim.NetworkServices.recordArp(dstDev, srcIp, srcIf ? srcIf.mac : "00D0.0000.0002", dstIf.name);
      }

      for (let i = 0; i < path.length; i++) {
        const node = NetSim.State.devices.find((d) => d.id === path[i]);
        if (node && node.type === "switch" && srcIf) {
          const portOnSw = i > 0 ? path[i - 1] : "Fa0/1";
          const link = NetSim.State.connections.find(
            (l) => (l.fromDeviceId === node.id && l.toDeviceId === portOnSw) || (l.toDeviceId === node.id && l.fromDeviceId === portOnSw)
          );
          const swPortName = link ? (link.fromDeviceId === node.id ? link.fromPort : link.toPort) : "Fa0/1";
          const swPortObj = node.interfaces.find((x) => x.name === swPortName);
          const vlanId = (swPortObj && swPortObj.accessVlan) || 1;
          NetSim.NetworkServices.recordMac(node, srcIf.mac, swPortName, vlanId);
        }
      }
    },

    sendSimplePdu(srcId, dstIdOrHost, customLabel = null) {
      const srcDev = NetSim.State.devices.find((d) => d.id === srcId);
      if (!srcDev) return { ok: false, info: "Perangkat sumber tidak ditemukan." };

      const resolvedIp = NetSim.NetworkServices.resolveHostname(dstIdOrHost, srcDev);
      let dstDev = NetSim.State.devices.find((d) => d.id === dstIdOrHost || d.name.toLowerCase() === String(dstIdOrHost).toLowerCase());
      if (!dstDev && resolvedIp) {
        dstDev = NetSim.State.devices.find((d) =>
          d.interfaces.some((i) => i.ip && i.ip.trim() === resolvedIp)
        );
      }

      if (!dstDev) {
        const timeStr = new Date().toLocaleTimeString("id-ID", { hour12: false });
        const evt = {
          id: `pdu_${this.seq++}`,
          time: timeStr,
          type: "ICMP",
          srcName: srcDev.name,
          dstName: customLabel || String(dstIdOrHost),
          status: "Failed",
          info: "Destination Host Unreachable (Host / DNS tidak ditemukan)"
        };
        NetSim.State.events.unshift(evt);
        this.renderLogs();
        NetSim.Notify.show(`Ping Gagal: host "${dstIdOrHost}" tidak ditemukan.`, "warning", 2500);
        return { ok: false, info: evt.info };
      }

      const srcPort = srcDev.interfaces.find((i) => i.connectedTo);
      const vlanCtx = (srcPort && srcPort.accessVlan) || 1;
      const path = this.findActivePath(srcDev.id, dstDev.id, vlanCtx);
      const timeStr = new Date().toLocaleTimeString("id-ID", { hour12: false });

      let success = Boolean(path);
      let info = path ? `Echo Reply (${path.length - 1} hop)` : "No Active Path (Port Down / VLAN / Unlinked)";

      if (path) {
        const ipCheck = this.evaluateIpReachability(srcDev, dstDev, path);
        success = ipCheck.ok;
        info = ipCheck.reason;
        if (success) {
          this.updateTablesAlongPath(srcDev, dstDev, path);
        }
      }

      const evt = {
        id: `pdu_${this.seq++}`,
        time: timeStr,
        type: "ICMP",
        srcName: srcDev.name,
        dstName: customLabel || dstDev.name,
        status: success ? "Successful" : "Failed",
        info
      };

      NetSim.State.events.unshift(evt);
      this.renderLogs();

      if (path && success) {
        this.animatePacketAlongPath(path);
        NetSim.Notify.show(`ICMP Ping: ${srcDev.name} → ${dstDev.name} Successful`, "success", 2400);
      } else {
        NetSim.Notify.show(`ICMP Ping Gagal: ${info}`, "warning", 2800);
      }

      return { ok: success, info, path };
    },

    animatePacketAlongPath(deviceIds) {
      const layer = document.getElementById("layer-packets");
      if (!layer || deviceIds.length < 2) return;

      const points = deviceIds
        .map((id) => NetSim.State.devices.find((d) => d.id === id))
        .filter(Boolean)
        .map((d) => ({ x: d.x, y: d.y }));

      if (points.length < 2) return;

      const svgNS = "http://www.w3.org/2000/svg";
      const pkt = document.createElementNS(svgNS, "g");
      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("x", "-9");
      rect.setAttribute("y", "-6");
      rect.setAttribute("width", "18");
      rect.setAttribute("height", "12");
      rect.setAttribute("rx", "2");
      rect.setAttribute("fill", "#2878D0");
      rect.setAttribute("stroke", "#FFFFFF");
      rect.setAttribute("stroke-width", "1.4");

      const env = document.createElementNS(svgNS, "path");
      env.setAttribute("d", "M-8 -5 L0 1 L8 -5");
      env.setAttribute("fill", "none");
      env.setAttribute("stroke", "#FFFFFF");
      env.setAttribute("stroke-width", "1.3");

      pkt.appendChild(rect);
      pkt.appendChild(env);
      layer.appendChild(pkt);

      const fullRoute = [...points, ...points.slice(0, -1).reverse()];
      let seg = 0;
      let startTime = null;
      const msPerHop = NetSim.State.ui.simMode === "simulation" ? 750 : 320;

      const step = (ts) => {
        if (!startTime) startTime = ts;
        const progress = Math.min(1, (ts - startTime) / msPerHop);
        const p0 = fullRoute[seg];
        const p1 = fullRoute[seg + 1];
        if (!p0 || !p1) {
          pkt.remove();
          return;
        }
        const cx = p0.x + (p1.x - p0.x) * progress;
        const cy = p0.y + (p1.y - p0.y) * progress;
        pkt.setAttribute("transform", `translate(${cx}, ${cy})`);

        if (progress < 1) {
          requestAnimationFrame(step);
        } else {
          seg++;
          startTime = null;
          if (seg < fullRoute.length - 1) {
            if (seg === points.length - 1) {
              rect.setAttribute("fill", "#16A34A");
            }
            requestAnimationFrame(step);
          } else {
            setTimeout(() => pkt.remove(), 220);
          }
        }
      };

      requestAnimationFrame(step);
    },

    renderLogs() {
      const tbody = document.getElementById("event-log-tbody");
      const pduBox = document.getElementById("pdu-list-container");

      if (tbody) {
        if (NetSim.State.events.length === 0) {
          tbody.innerHTML = `<tr class="empty-row"><td colspan="4">Belum ada paket disimulasikan.</td></tr>`;
        } else {
          tbody.innerHTML = NetSim.State.events
            .slice(0, 30)
            .map(
              (ev) => `
              <tr>
                <td>${escapeHtml(ev.time)}</td>
                <td><strong>${escapeHtml(ev.type)}</strong></td>
                <td>${escapeHtml(ev.srcName)} → ${escapeHtml(ev.dstName)}</td>
                <td style="color:${ev.status === "Successful" ? "#16A34A" : "#DC2626"};font-weight:600;">${escapeHtml(ev.status)}</td>
              </tr>`
            )
            .join("");
        }
      }

      if (pduBox) {
        if (NetSim.State.events.length === 0) {
          pduBox.innerHTML = `Gunakan tool <strong>PDU</strong> pada toolbar untuk mengirim ICMP Echo antar perangkat yang terhubung.`;
        } else {
          pduBox.innerHTML = NetSim.State.events
            .slice(0, 20)
            .map(
              (ev) => `
              <div style="padding:6px;border-bottom:1px solid #DCE2EA;font-size:11.5px;">
                <div style="display:flex;justify-content:space-between;font-weight:700;">
                  <span>${escapeHtml(ev.srcName)} → ${escapeHtml(ev.dstName)}</span>
                  <span style="color:${ev.status === "Successful" ? "#16A34A" : "#DC2626"};">${escapeHtml(ev.status)}</span>
                </div>
                <div style="color:#5C6C84;font-size:10.5px;">${escapeHtml(ev.info)} • ${escapeHtml(ev.time)}</div>
              </div>`
            )
            .join("");
        }
      }
    }
  };

  /* ========================================================================
     7. WORKSPACE TOPOLOGY MANAGER, DRAG ENGINE, INSPECTOR & CLI
     ======================================================================== */
  NetSim.Workspace = {
    lastTapTime: 0,
    lastTapDeviceId: null,
    longPressTimer: null,
    dragState: null,

    shouldBypassNodeEvents() {
      const ui = NetSim.State.ui;
      return ui.activeTool === "move" || ui.activeTool === "note" || Boolean(ui.armedDeviceType);
    },

    addDevice(typeId, x, y, customName = null, opts = {}) {
      if (!opts.skipHistory) NetSim.History.push();
      const device = NetSim.DeviceFactory.createDevice(typeId, x, y, customName);
      NetSim.State.devices.push(device);
      NetSim.State.project.dirty = true;
      NetSim.State.project.updatedAt = new Date().toISOString();

      this.hideEmptyState();
      this.selectOnly(device.id);
      this.renderAll();
      NetSim.UI.syncStatusBar();
      return device;
    },

    placeDeviceFromCatalog(typeId, wsX, wsY) {
      const dev = this.addDevice(typeId, wsX, wsY);
      this.disarmPlacement();
      NetSim.Notify.show(`${dev.name} (${dev.model}) ditempatkan di (${dev.x}, ${dev.y})`, "success", 2000);
      return dev;
    },

    placeDeviceAtViewportCenter(typeId) {
      const stage = document.getElementById("canvas-stage");
      const rect = stage.getBoundingClientRect();
      const center = NetSim.Viewport.screenToWorkspace(
        rect.left + rect.width / 2 + (NetSim.State.devices.length % 5) * 24,
        rect.top + rect.height / 2 + (NetSim.State.devices.length % 4) * 24
      );
      return this.placeDeviceFromCatalog(typeId, center.x, center.y);
    },

    armPlacement(typeId) {
      const spec = NetSim.DeviceCatalog.findDeviceSpec(typeId);
      if (!spec) return;

      NetSim.Connections.disarmCable();
      this.clearSelection();
      NetSim.State.ui.armedDeviceType = typeId;
      NetSim.UI.setActiveTool("select");

      const banner = document.getElementById("placement-banner");
      const textEl = document.getElementById("placement-banner-text");
      const stage = document.getElementById("canvas-stage");

      if (textEl) textEl.textContent = `Tap workspace untuk menaruh ${spec.name} (${spec.model})`;
      if (banner) banner.hidden = false;
      if (stage) stage.classList.add("cursor-crosshair");
    },

    disarmPlacement() {
      NetSim.State.ui.armedDeviceType = null;
      const banner = document.getElementById("placement-banner");
      const stage = document.getElementById("canvas-stage");
      if (banner && !NetSim.State.ui.armedCableType && NetSim.State.ui.activeTool !== "simple-pdu" && NetSim.State.ui.activeTool !== "note") {
        banner.hidden = true;
      }
      if (stage && NetSim.State.ui.activeTool === "select" && !NetSim.State.ui.armedCableType) {
        stage.classList.remove("cursor-crosshair");
      }
      document.querySelectorAll(".device-card:not([data-category='connections']).selected").forEach((c) => {
        c.classList.remove("selected");
      });
    },

    selectOnly(deviceId) {
      NetSim.State.selectedIds = deviceId ? [deviceId] : [];
      this.updateSelectionUI();
    },

    toggleSelection(deviceId) {
      const idx = NetSim.State.selectedIds.indexOf(deviceId);
      if (idx === -1) NetSim.State.selectedIds.push(deviceId);
      else NetSim.State.selectedIds.splice(idx, 1);
      this.updateSelectionUI();
    },

    selectAll() {
      NetSim.State.selectedIds = NetSim.State.devices.map((d) => d.id);
      this.updateSelectionUI();
      if (NetSim.State.selectedIds.length > 0) {
        NetSim.Notify.show(`${NetSim.State.selectedIds.length} perangkat dipilih.`, "info", 1500);
      }
    },

    clearSelection() {
      NetSim.State.selectedIds = [];
      this.updateSelectionUI();
    },

    updateSelectionUI() {
      const selectedSet = new Set(NetSim.State.selectedIds);
      document.querySelectorAll(".ws-device-node").forEach((node) => {
        node.classList.toggle("selected", selectedSet.has(node.dataset.deviceId));
      });

      const bar = document.getElementById("selection-action-bar");
      const countLabel = document.getElementById("sel-count-label");
      const banner = document.getElementById("placement-banner");
      const count = NetSim.State.selectedIds.length;

      if (bar && countLabel) {
        if (count > 0) {
          countLabel.textContent = `${count} terpilih`;
          bar.style.top = banner && !banner.hidden ? "52px" : "12px";
          bar.hidden = false;
        } else {
          bar.hidden = true;
        }
      }
    },

    deleteDeviceById(deviceId, opts = {}) {
      if (!opts.skipHistory) NetSim.History.push();
      if (NetSim.State.ui.pendingLink && NetSim.State.ui.pendingLink.fromDeviceId === deviceId) {
        NetSim.Connections.disarmCable();
      }
      if (NetSim.State.ui.pendingPduFromId === deviceId) {
        NetSim.Simulation.resetPendingPdu();
      }

      const linkedIds = NetSim.State.connections
        .filter((c) => c.fromDeviceId === deviceId || c.toDeviceId === deviceId)
        .map((c) => c.id);
      linkedIds.forEach((lid) => NetSim.Connections.deleteLink(lid, { skipHistory: true }));

      const before = NetSim.State.devices.length;
      NetSim.State.devices = NetSim.State.devices.filter((d) => d.id !== deviceId);
      NetSim.State.selectedIds = NetSim.State.selectedIds.filter((id) => id !== deviceId);

      if (NetSim.State.devices.length !== before) {
        NetSim.State.project.dirty = true;
        this.renderAll();
        NetSim.Connections.renderAll();
        this.updateSelectionUI();
        NetSim.UI.syncStatusBar();
      }
    },

    deleteSelected() {
      const ids = [...NetSim.State.selectedIds];
      if (ids.length === 0) {
        NetSim.Notify.show("Tidak ada perangkat yang dipilih.", "warning", 1600);
        return;
      }
      NetSim.History.push();
      ids.forEach((id) => this.deleteDeviceById(id, { skipHistory: true }));
      NetSim.Notify.show(`${ids.length} perangkat dihapus.`, "info", 1800);
    },

    duplicateSelected() {
      const ids = [...NetSim.State.selectedIds];
      if (ids.length === 0) {
        NetSim.Notify.show("Pilih perangkat terlebih dahulu untuk diduplikasi.", "warning", 1800);
        return;
      }

      NetSim.History.push();
      const newIds = [];
      ids.forEach((id) => {
        const orig = NetSim.State.devices.find((d) => d.id === id);
        if (!orig) return;
        const copy = NetSim.DeviceFactory.createDevice(orig.type, orig.x + 48, orig.y + 48);
        NetSim.State.devices.push(copy);
        newIds.push(copy.id);
      });

      NetSim.State.selectedIds = newIds;
      NetSim.State.project.dirty = true;
      this.renderAll();
      this.updateSelectionUI();
      NetSim.UI.syncStatusBar();
      NetSim.Notify.show(`${newIds.length} perangkat berhasil diduplikasi.`, "success", 1800);
    },

    renameDevice(deviceId, newName) {
      const dev = NetSim.State.devices.find((d) => d.id === deviceId);
      const clean = (newName || "").trim();
      if (!dev || !clean) return false;
      NetSim.History.push();
      dev.name = clean;
      dev.hostname = clean.replace(/\s+/g, "-");
      NetSim.State.project.dirty = true;
      this.renderAll();
      NetSim.Connections.syncLinksSummaryPanel();
      return true;
    },

    openRenameModal(deviceId) {
      const dev = NetSim.State.devices.find((d) => d.id === deviceId);
      if (!dev) return;

      NetSim.Modal.open({
        title: `Rename Device — ${dev.name}`,
        bodyHTML: `
          <label style="display:block;font-weight:600;margin-bottom:6px;">Label / Hostname Perangkat</label>
          <input type="text" id="input-device-rename" value="${escapeHtml(dev.name)}"
            style="width:100%;padding:8px 10px;border:1px solid #DCE2EA;border-radius:5px;" />
        `,
        footerButtons: [
          { label: "Batal", variant: "btn-ghost", onClick: () => NetSim.Modal.close() },
          {
            label: "Simpan",
            variant: "btn-primary",
            onClick: () => {
              const val = document.getElementById("input-device-rename").value;
              if (this.renameDevice(dev.id, val)) {
                NetSim.Notify.show(`Perangkat diubah menjadi ${dev.name}`, "success", 1800);
              }
              NetSim.Modal.close();
            }
          }
        ]
      });
    },

    executeCliCommand(dev, rawLine) {
      const line = String(rawLine || "").trim();
      if (!line) return "";
      dev.config.cliHistory = dev.config.cliHistory || [];
      dev.config.cliHistory.push(`${dev.hostname}# ${line}`);

      const parts = line.toLowerCase().split(/\s+/);
      const cmd = parts[0];

      if (cmd === "help" || cmd === "?") {
        return "Perintah: enable | conf t | hostname <nama> | int <port> | ip address <ip> <mask> | no shutdown | shutdown | show ip int brief | show run | ping <ip/host>";
      }
      if (cmd === "enable" || cmd === "en" || cmd === "configure" || cmd === "conf") {
        return `${dev.hostname}(config)# OK`;
      }
      if (cmd === "hostname" && parts[1]) {
        const hn = line.split(/\s+/)[1].trim();
        dev.hostname = hn;
        dev.name = hn;
        this.renderAll();
        return `Hostname diubah menjadi ${hn}`;
      }
      if ((cmd === "interface" || cmd === "int") && parts[1]) {
        const targetIf = dev.interfaces.find((i) => i.name.toLowerCase() === parts[1]);
        if (!targetIf) return `% Invalid interface ${parts[1]}`;
        dev.config._selectedIf = targetIf.name;
        return `Masuk ke konfigurasi interface ${targetIf.name}`;
      }
      if (cmd === "ip" && parts[1] === "address" && parts[2]) {
        const ifName = dev.config._selectedIf || (dev.interfaces[0] && dev.interfaces[0].name);
        const targetIf = dev.interfaces.find((i) => i.name === ifName);
        if (!targetIf) return "% Pilih interface terlebih dahulu (contoh: int gig0/0)";
        targetIf.ip = parts[2];
        targetIf.mask = parts[3] || "255.255.255.0";
        this.renderAll();
        return `${targetIf.name} IP diatur ke ${targetIf.ip} ${targetIf.mask}`;
      }
      if (cmd === "no" && parts[1] === "shutdown") {
        const ifName = dev.config._selectedIf || (dev.interfaces[0] && dev.interfaces[0].name);
        const targetIf = dev.interfaces.find((i) => i.name === ifName);
        if (!targetIf) return "% Interface tidak ditemukan";
        targetIf.adminUp = true;
        NetSim.Connections.recalculateAllLinks();
        this.renderAll();
        return `%LINK-3-UPDOWN: Interface ${targetIf.name}, changed state to up`;
      }
      if (cmd === "shutdown") {
        const ifName = dev.config._selectedIf || (dev.interfaces[0] && dev.interfaces[0].name);
        const targetIf = dev.interfaces.find((i) => i.name === ifName);
        if (!targetIf) return "% Interface tidak ditemukan";
        targetIf.adminUp = false;
        NetSim.Connections.recalculateAllLinks();
        this.renderAll();
        return `%LINK-5-CHANGED: Interface ${targetIf.name}, changed state to administratively down`;
      }
      if (cmd === "show" && parts[1] === "ip") {
        return dev.interfaces
          .map((i) => `${i.name.padEnd(16)} ${(i.ip || "unassigned").padEnd(16)} ${i.adminUp ? "up" : "down"}`)
          .join("\n");
      }
      if (cmd === "show" && parts[1] === "run") {
        const ifs = dev.interfaces
          .map((i) => `interface ${i.name}\n ip address ${i.ip || "none"} ${i.mask || ""}\n ${i.adminUp ? "no shutdown" : "shutdown"}`)
          .join("\n");
        return `hostname ${dev.hostname}\n${ifs}`;
      }
      if (cmd === "ping" && parts[1]) {
        const res = NetSim.Simulation.sendSimplePdu(dev.id, parts[1]);
        return res.ok ? `Sending 5, 100-byte ICMP Echos to ${parts[1]}: Success — ${res.info}` : `Ping failed: ${res.info}`;
      }

      return `% Unknown command "${line}" (ketik "help" untuk daftar perintah)`;
    },

    openDeviceInspector(deviceId, initialTab = "config") {
      const dev = NetSim.State.devices.find((d) => d.id === deviceId);
      if (!dev) return;

      const isSwitch = dev.type === "switch";
      const isRouterLike = dev.type === "router" || dev.type === "firewall";

      const renderPortsTab = () => {
        const rows = dev.interfaces
          .map((iface) => {
            let peerLabel = "Unconnected";
            if (iface.connectedTo) {
              const peerDev = NetSim.State.devices.find((d) => d.id === iface.connectedTo.deviceId);
              peerLabel = `${peerDev ? peerDev.name : "?"} (${iface.connectedTo.port})`;
            }
            return `
            <tr>
              <td><strong>${escapeHtml(iface.name)}</strong><div style="font-size:10px;color:#5C6C84;">${escapeHtml(iface.medium)} • ${escapeHtml(iface.mac)}</div></td>
              <td>
                <input type="text" data-if-ip="${escapeHtml(iface.name)}" value="${escapeHtml(iface.ip || "")}" placeholder="192.168.1.1"
                  style="width:105px;padding:3px 6px;border:1px solid #DCE2EA;border-radius:4px;font-family:monospace;font-size:11px;" />
                <input type="text" data-if-mask="${escapeHtml(iface.name)}" value="${escapeHtml(iface.mask || "")}" placeholder="255.255.255.0"
                  style="width:105px;padding:3px 6px;border:1px solid #DCE2EA;border-radius:4px;font-family:monospace;font-size:11px;margin-top:3px;" />
                ${
                  isSwitch && iface.medium === "ethernet"
                    ? `<div style="margin-top:4px;font-size:10.5px;">VLAN: <input type="number" min="1" max="4094" data-if-vlan="${escapeHtml(iface.name)}" value="${escapeHtml(iface.accessVlan || 1)}" style="width:52px;padding:2px 4px;border:1px solid #DCE2EA;border-radius:4px;" /></div>`
                    : ""
                }
              </td>
              <td>
                <div style="font-size:10.5px;color:#5C6C84;margin-bottom:4px;">${escapeHtml(peerLabel)}</div>
                <button type="button" class="sel-bar-btn" data-toggle-if-power="${escapeHtml(iface.name)}"
                  style="background:${iface.adminUp ? "#DCFCE7" : "#FEE2E2"};color:${iface.adminUp ? "#15803D" : "#B91C1C"};border-color:transparent;">
                  ${iface.adminUp ? "ON (UP)" : "OFF (Down)"}
                </button>
              </td>
            </tr>`;
          })
          .join("");

        return `
          <div style="border:1px solid #DCE2EA;border-radius:5px;overflow:auto;">
            <table class="event-table">
              <thead><tr><th>Interface</th><th>IPv4 / Mask${isSwitch ? " / VLAN" : ""}</th><th>Peer &amp; Power</th></tr></thead>
              <tbody id="inspector-if-tbody">${rows}</tbody>
            </table>
          </div>
          <div style="margin-top:10px;display:flex;justify-content:flex-end;">
            <button type="button" class="btn btn-primary" id="btn-save-if-ip">Simpan IP &amp; Port</button>
          </div>
        `;
      };

      const renderConfigTab = () => {
        const dhcp = (dev.config.services && dev.config.services.dhcp) || {};
        const arpRows = (dev.config.arpTable || [])
          .map((a) => `<tr><td><code>${escapeHtml(a.ip)}</code></td><td><code>${escapeHtml(a.mac)}</code></td><td>${escapeHtml(a.interfaceName || "")}</td></tr>`)
          .join("");
        const macRows = (dev.config.macTable || [])
          .map((m) => `<tr><td><code>${escapeHtml(m.mac)}</code></td><td>${escapeHtml(m.port)}</td><td>VLAN ${escapeHtml(m.vlan || 1)}</td></tr>`)
          .join("");

        return `
          <div class="prop-grid">
            <div class="prop-box"><span>Model &amp; Type</span><strong>${escapeHtml(dev.model)} (${escapeHtml(dev.type)})</strong></div>
            <div class="prop-box"><span>Position</span><strong>X: ${dev.x}, Y: ${dev.y}</strong></div>
          </div>
          <div style="margin-bottom:10px;">
            <label style="display:block;font-weight:600;margin-bottom:4px;">Device Name / Hostname</label>
            <div style="display:flex;gap:8px;">
              <input type="text" id="inspector-name-input" value="${escapeHtml(dev.name)}" style="flex:1;padding:6px 10px;border:1px solid #DCE2EA;border-radius:5px;" />
              <button type="button" class="btn btn-secondary" id="btn-save-inspector-name">Update</button>
            </div>
          </div>
          ${
            !isSwitch
              ? `<div class="prop-grid">
                  <div class="prop-box">
                    <span>Default Gateway</span>
                    <input type="text" id="cfg-gateway-input" value="${escapeHtml(dev.config.gateway || "")}" placeholder="192.168.1.1" style="width:100%;margin-top:3px;padding:4px 6px;border:1px solid #DCE2EA;border-radius:4px;font-family:monospace;font-size:11px;" />
                  </div>
                  <div class="prop-box">
                    <span>DNS Server</span>
                    <input type="text" id="cfg-dns-input" value="${escapeHtml(dev.config.dns || "")}" placeholder="8.8.8.8" style="width:100%;margin-top:3px;padding:4px 6px;border:1px solid #DCE2EA;border-radius:4px;font-family:monospace;font-size:11px;" />
                  </div>
                </div>
                <div style="margin-bottom:10px;display:flex;gap:8px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-secondary" id="btn-save-net-cfg">Simpan Gateway &amp; DNS</button>
                  <button type="button" class="btn btn-ghost" id="btn-req-dhcp">Request DHCP IP</button>
                </div>`
              : ""
          }
          ${
            isRouterLike || dev.type === "server"
              ? `<div style="border:1px solid #DCE2EA;border-radius:6px;padding:8px;margin-bottom:10px;background:#F7F9FC;">
                  <label style="display:flex;align-items:center;gap:6px;font-weight:700;margin-bottom:6px;">
                    <input type="checkbox" id="cfg-dhcp-enabled" ${dhcp.enabled ? "checked" : ""} /> Aktifkan DHCP Pool Server
                  </label>
                  <div class="prop-grid" style="margin-bottom:6px;">
                    <div class="prop-box"><span>Start IP</span><input type="text" id="cfg-dhcp-start" value="${escapeHtml(dhcp.startIp || "192.168.1.10")}" style="width:100%;margin-top:2px;padding:3px 6px;border:1px solid #DCE2EA;border-radius:4px;font-size:11px;" /></div>
                    <div class="prop-box"><span>Gateway</span><input type="text" id="cfg-dhcp-gw" value="${escapeHtml(dhcp.gateway || "192.168.1.1")}" style="width:100%;margin-top:2px;padding:3px 6px;border:1px solid #DCE2EA;border-radius:4px;font-size:11px;" /></div>
                  </div>
                  <button type="button" class="btn btn-secondary" id="btn-save-dhcp">Simpan DHCP</button>
                </div>`
              : ""
          }
          <div style="font-weight:700;margin-bottom:4px;font-size:12px;">${isSwitch ? "MAC Address Table" : "ARP Table"}</div>
          <div style="border:1px solid #DCE2EA;border-radius:5px;overflow:auto;">
            <table class="event-table">
              ${
                isSwitch
                  ? `<thead><tr><th>MAC</th><th>Port</th><th>VLAN</th></tr></thead><tbody>${macRows || `<tr><td colspan="3" style="color:#8695AA;">Kosong (kirim PDU untuk belajar MAC)</td></tr>`}</tbody>`
                  : `<thead><tr><th>IP</th><th>MAC</th><th>Interface</th></tr></thead><tbody>${arpRows || `<tr><td colspan="3" style="color:#8695AA;">Kosong (kirim PDU / Ping)</td></tr>`}</tbody>`
              }
            </table>
          </div>
        `;
      };

      const renderCliTab = () => {
        const hist = (dev.config.cliHistory || []).join("\n");
        return `
          <div style="font-size:11.5px;color:#5C6C84;margin-bottom:6px;">Contoh: <code>enable</code>, <code>int gig0/0</code>, <code>ip address 192.168.1.1 255.255.255.0</code>, <code>no shutdown</code>, <code>show ip int brief</code>, <code>ping 192.168.1.10</code></div>
          <pre id="cli-output-box" style="background:#0F172A;color:#E2E8F0;padding:10px;border-radius:6px;height:150px;overflow:auto;font-family:monospace;font-size:11px;margin-bottom:8px;white-space:pre-wrap;">${escapeHtml(hist || `${dev.hostname}> Ketik perintah lalu tekan Jalankan...`)}</pre>
          <div style="display:flex;gap:6px;">
            <input type="text" id="cli-cmd-input" placeholder="Ketik perintah IOS CLI..." style="flex:1;padding:7px 10px;border:1px solid #DCE2EA;border-radius:5px;font-family:monospace;font-size:12px;" />
            <button type="button" class="btn btn-primary" id="btn-run-cli">Jalankan</button>
          </div>
        `;
      };

      const renderBody = (tab) => `
        <div style="display:flex;gap:6px;margin-bottom:12px;border-bottom:1px solid #DCE2EA;padding-bottom:8px;">
          <button type="button" class="sel-bar-btn ${tab === "config" ? "active" : ""}" data-insp-tab="config" style="${tab === "config" ? "background:#EAF3FF;border-color:#2878D0;color:#2878D0;" : ""}">Config</button>
          <button type="button" class="sel-bar-btn ${tab === "ports" ? "active" : ""}" data-insp-tab="ports" style="${tab === "ports" ? "background:#EAF3FF;border-color:#2878D0;color:#2878D0;" : ""}">Ports / IP</button>
          <button type="button" class="sel-bar-btn ${tab === "cli" ? "active" : ""}" data-insp-tab="cli" style="${tab === "cli" ? "background:#EAF3FF;border-color:#2878D0;color:#2878D0;" : ""}">CLI</button>
        </div>
        <div id="inspector-tab-content">${tab === "ports" ? renderPortsTab() : tab === "cli" ? renderCliTab() : renderConfigTab()}</div>
      `;

      NetSim.Modal.open({
        title: `${dev.name} (${dev.model}) — Device Inspector`,
        bodyHTML: renderBody(initialTab),
        footerButtons: [
          {
            label: "Duplicate",
            variant: "btn-secondary",
            onClick: () => {
              this.selectOnly(dev.id);
              this.duplicateSelected();
              NetSim.Modal.close();
            }
          },
          {
            label: "Hapus Perangkat",
            variant: "btn-danger",
            onClick: () => {
              this.deleteDeviceById(dev.id);
              NetSim.Modal.close();
              NetSim.Notify.show(`${dev.name} dihapus.`, "info", 1600);
            }
          },
          { label: "Selesai", variant: "btn-primary", onClick: () => NetSim.Modal.close() }
        ]
      });

      const attachHandlers = (currentTab) => {
        document.querySelectorAll("[data-insp-tab]").forEach((tBtn) => {
          tBtn.addEventListener("click", () => {
            const nextTab = tBtn.dataset.inspTab;
            document.getElementById("modal-body").innerHTML = renderBody(nextTab);
            attachHandlers(nextTab);
          });
        });

        if (currentTab === "config") {
          const saveName = document.getElementById("btn-save-inspector-name");
          if (saveName) {
            saveName.addEventListener("click", () => {
              const val = document.getElementById("inspector-name-input").value;
              if (this.renameDevice(dev.id, val)) {
                document.getElementById("modal-title").textContent = `${dev.name} (${dev.model}) — Device Inspector`;
                NetSim.Notify.show("Nama perangkat disimpan.", "success", 1500);
              }
            });
          }
          const saveNet = document.getElementById("btn-save-net-cfg");
          if (saveNet) {
            saveNet.addEventListener("click", () => {
              NetSim.History.push();
              dev.config.gateway = (document.getElementById("cfg-gateway-input").value || "").trim();
              dev.config.dns = (document.getElementById("cfg-dns-input").value || "").trim();
              NetSim.State.project.dirty = true;
              NetSim.Notify.show("Gateway & DNS disimpan.", "success", 1500);
            });
          }
          const reqDhcp = document.getElementById("btn-req-dhcp");
          if (reqDhcp) {
            reqDhcp.addEventListener("click", () => {
              NetSim.History.push();
              const r = NetSim.NetworkServices.requestDhcp(dev.id);
              NetSim.Notify.show(r.msg, r.ok ? "success" : "warning", 2400);
              if (r.ok) {
                this.renderAll();
                document.getElementById("modal-body").innerHTML = renderBody("config");
                attachHandlers("config");
              }
            });
          }
          const saveDhcp = document.getElementById("btn-save-dhcp");
          if (saveDhcp) {
            saveDhcp.addEventListener("click", () => {
              NetSim.History.push();
              dev.config.services.dhcp.enabled = Boolean(document.getElementById("cfg-dhcp-enabled").checked);
              dev.config.services.dhcp.startIp = (document.getElementById("cfg-dhcp-start").value || "192.168.1.10").trim();
              dev.config.services.dhcp.gateway = (document.getElementById("cfg-dhcp-gw").value || "192.168.1.1").trim();
              NetSim.State.project.dirty = true;
              NetSim.Notify.show("Konfigurasi DHCP disimpan.", "success", 1500);
            });
          }
        } else if (currentTab === "ports") {
          document.querySelectorAll("[data-toggle-if-power]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const ifName = btn.dataset.toggleIfPower;
              const targetIf = dev.interfaces.find((i) => i.name === ifName);
              if (!targetIf) return;
              NetSim.History.push();
              targetIf.adminUp = !targetIf.adminUp;
              NetSim.Connections.recalculateAllLinks();
              this.renderAll();
              document.getElementById("modal-body").innerHTML = renderBody("ports");
              attachHandlers("ports");
              NetSim.Notify.show(
                `${dev.name} ${ifName}: ${targetIf.adminUp ? "NO SHUTDOWN (UP)" : "SHUTDOWN (DOWN)"}`,
                targetIf.adminUp ? "success" : "warning",
                1600
              );
            });
          });
          const saveIpBtn = document.getElementById("btn-save-if-ip");
          if (saveIpBtn) {
            saveIpBtn.addEventListener("click", () => {
              NetSim.History.push();
              dev.interfaces.forEach((iface) => {
                const ipEl = document.querySelector(`[data-if-ip="${iface.name}"]`);
                const maskEl = document.querySelector(`[data-if-mask="${iface.name}"]`);
                const vlanEl = document.querySelector(`[data-if-vlan="${iface.name}"]`);
                if (ipEl) iface.ip = ipEl.value.trim();
                if (maskEl) iface.mask = maskEl.value.trim();
                if (vlanEl && iface.accessVlan !== null) iface.accessVlan = Math.max(1, Number(vlanEl.value || 1));
              });
              NetSim.State.project.dirty = true;
              this.renderAll();
              NetSim.Notify.show("IP & port perangkat diperbarui.", "success", 1600);
            });
          }
        } else if (currentTab === "cli") {
          const runBtn = document.getElementById("btn-run-cli");
          const inputEl = document.getElementById("cli-cmd-input");
          const outBox = document.getElementById("cli-output-box");
          const runLine = () => {
            const txt = inputEl.value;
            if (!txt.trim()) return;
            const out = this.executeCliCommand(dev, txt);
            dev.config.cliHistory.push(out);
            outBox.textContent = dev.config.cliHistory.join("\n");
            outBox.scrollTop = outBox.scrollHeight;
            inputEl.value = "";
          };
          if (runBtn) runBtn.addEventListener("click", runLine);
          if (inputEl) {
            inputEl.addEventListener("keydown", (e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                runLine();
              }
            });
          }
        }
      };

      attachHandlers(initialTab);
    },

    promptAddNote(wsX, wsY, existingNote = null) {
      NetSim.Modal.open({
        title: existingNote ? "Edit Catatan Workspace" : "Tambah Catatan Workspace",
        bodyHTML: `
          <label style="display:block;font-weight:600;margin-bottom:6px;">Teks Catatan Topologi (mis. Subnet / VLAN)</label>
          <input type="text" id="input-ws-note" value="${escapeHtml(existingNote ? existingNote.text : "")}" placeholder="Contoh: LAN 192.168.10.0/24"
            style="width:100%;padding:8px 10px;border:1px solid #DCE2EA;border-radius:5px;" />
        `,
        footerButtons: [
          ...(existingNote
            ? [
                {
                  label: "Hapus",
                  variant: "btn-danger",
                  onClick: () => {
                    NetSim.History.push();
                    NetSim.State.notes = NetSim.State.notes.filter((n) => n.id !== existingNote.id);
                    this.renderNotes();
                    NetSim.Modal.close();
                  }
                }
              ]
            : []),
          { label: "Batal", variant: "btn-ghost", onClick: () => NetSim.Modal.close() },
          {
            label: "Simpan",
            variant: "btn-primary",
            onClick: () => {
              const txt = document.getElementById("input-ws-note").value.trim();
              if (txt) {
                NetSim.History.push();
                if (existingNote) {
                  existingNote.text = txt;
                } else {
                  NetSim.State.notes.push({
                    id: `note_${Date.now().toString(36)}`,
                    x: NetSim.DeviceFactory.snapCoord(wsX),
                    y: NetSim.DeviceFactory.snapCoord(wsY),
                    text: txt
                  });
                }
                NetSim.State.project.dirty = true;
                this.hideEmptyState();
                this.renderNotes();
              }
              NetSim.Modal.close();
              if (NetSim.State.ui.activeTool === "note") {
                NetSim.UI.setActiveTool("select");
              }
            }
          }
        ]
      });
    },

    renderNotes() {
      const layer = document.getElementById("layer-notes");
      if (!layer) return;
      const svgNS = "http://www.w3.org/2000/svg";
      layer.innerHTML = "";

      NetSim.State.notes.forEach((note) => {
        const g = document.createElementNS(svgNS, "g");
        g.setAttribute("class", "ws-note-node");
        g.setAttribute("transform", `translate(${note.x}, ${note.y})`);

        const width = Math.max(110, note.text.length * 6.8 + 20);
        const rect = document.createElementNS(svgNS, "rect");
        rect.setAttribute("class", "ws-note-box");
        rect.setAttribute("x", "0");
        rect.setAttribute("y", "-14");
        rect.setAttribute("width", String(width));
        rect.setAttribute("height", "26");
        rect.setAttribute("rx", "5");
        g.appendChild(rect);

        const text = document.createElementNS(svgNS, "text");
        text.setAttribute("class", "ws-note-text");
        text.setAttribute("x", "10");
        text.setAttribute("y", "3");
        text.textContent = note.text;
        g.appendChild(text);

        g.addEventListener("pointerdown", (e) => {
          e.stopPropagation();
          if (NetSim.State.ui.activeTool === "delete") {
            NetSim.History.push();
            NetSim.State.notes = NetSim.State.notes.filter((n) => n.id !== note.id);
            this.renderNotes();
            NetSim.Notify.show("Catatan dihapus.", "info", 1400);
          } else {
            this.promptAddNote(note.x, note.y, note);
          }
        });

        layer.appendChild(g);
      });
    },

    loadStarterTopology() {
      NetSim.History.push();
      NetSim.State.devices = [];
      NetSim.State.connections = [];
      NetSim.State.notes = [];
      NetSim.State.counters = {};

      const r0 = this.addDevice("router", 192, 72, null, { skipHistory: true });
      const r0Gig = r0.interfaces.find((i) => i.name === "Gig0/0");
      if (r0Gig) {
        r0Gig.adminUp = true;
        r0Gig.ip = "192.168.1.1";
        r0Gig.mask = "255.255.255.0";
      }

      const sw0 = this.addDevice("switch", 192, 192, null, { skipHistory: true });
      const pc0 = this.addDevice("pc", 72, 312, null, { skipHistory: true });
      const pc1 = this.addDevice("pc", 192, 312, null, { skipHistory: true });
      const srv0 = this.addDevice("server", 312, 312, null, { skipHistory: true });

      const pc0If = pc0.interfaces.find((i) => i.name === "FastEthernet0");
      if (pc0If) { pc0If.ip = "192.168.1.10"; pc0If.mask = "255.255.255.0"; }
      pc0.config.gateway = "192.168.1.1";

      const pc1If = pc1.interfaces.find((i) => i.name === "FastEthernet0");
      if (pc1If) { pc1If.ip = "192.168.1.11"; pc1If.mask = "255.255.255.0"; }
      pc1.config.gateway = "192.168.1.1";

      const srvIf = srv0.interfaces.find((i) => i.name === "FastEthernet0");
      if (srvIf) { srvIf.ip = "192.168.1.100"; srvIf.mask = "255.255.255.0"; }
      srv0.config.gateway = "192.168.1.1";

      NetSim.Connections.createLink("straight-through", r0.id, "Gig0/0", sw0.id, "Gig0/1", { skipHistory: true });
      NetSim.Connections.createLink("straight-through", sw0.id, "Fa0/1", pc0.id, "FastEthernet0", { skipHistory: true });
      NetSim.Connections.createLink("straight-through", sw0.id, "Fa0/2", pc1.id, "FastEthernet0", { skipHistory: true });
      NetSim.Connections.createLink("straight-through", sw0.id, "Fa0/3", srv0.id, "FastEthernet0", { skipHistory: true });

      NetSim.State.notes.push({
        id: "note_lan1",
        x: 36,
        y: 36,
        text: "LAN 192.168.1.0/24 (GW 192.168.1.1)"
      });

      this.renderNotes();
      this.clearSelection();
      NetSim.Viewport.fitToScreen();
      NetSim.Notify.show("Contoh topologi 5 perangkat & 4 kabel (IP 192.168.1.0/24) dimuat!", "success", 2400);
    },

    hideEmptyState() {
      const empty = document.getElementById("workspace-empty-state");
      if (empty) empty.classList.add("hidden");
    },

    showEmptyState() {
      const empty = document.getElementById("workspace-empty-state");
      if (empty) empty.classList.remove("hidden");
    },

    parseSvgFragment(svgString) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgString.trim(), "image/svg+xml");
      const svgRoot = doc.documentElement;
      const frag = document.createDocumentFragment();
      if (svgRoot && !svgRoot.querySelector("parsererror")) {
        Array.from(svgRoot.childNodes).forEach((node) => {
          frag.appendChild(document.importNode(node, true));
        });
      }
      return frag;
    },

    startDeviceDrag(deviceId, e) {
      if (NetSim.State.ui.activeTool !== "select") return;
      if (NetSim.State.ui.armedDeviceType || NetSim.State.ui.armedCableType) return;

      const isMulti = Boolean(e.shiftKey || NetSim.State.ui.multiSelectMode);
      const alreadySelected = NetSim.State.selectedIds.includes(deviceId);
      let deselectCandidateId = null;

      if (!alreadySelected) {
        if (isMulti) {
          this.toggleSelection(deviceId);
        } else {
          this.selectOnly(deviceId);
        }
      } else if (isMulti) {
        deselectCandidateId = deviceId;
      }

      const origCoords = new Map();
      NetSim.State.selectedIds.forEach((id) => {
        const d = NetSim.State.devices.find((item) => item.id === id);
        if (d) origCoords.set(id, { x: d.x, y: d.y });
      });

      this.dragState = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        moved: false,
        historySaved: false,
        deselectCandidateId,
        origCoords
      };
    },

    handleDeviceDragMove(e) {
      if (!this.dragState || this.dragState.pointerId !== e.pointerId) return false;

      const dxScreen = e.clientX - this.dragState.startClientX;
      const dyScreen = e.clientY - this.dragState.startClientY;
      if (!this.dragState.moved && Math.hypot(dxScreen, dyScreen) < 5) {
        return true;
      }

      if (!this.dragState.historySaved) {
        NetSim.History.push();
        this.dragState.historySaved = true;
      }

      this.dragState.moved = true;
      clearTimeout(this.longPressTimer);

      const zoom = NetSim.State.viewport.zoom || 1;
      const dxWs = dxScreen / zoom;
      const dyWs = dyScreen / zoom;

      this.dragState.origCoords.forEach((orig, id) => {
        const dev = NetSim.State.devices.find((d) => d.id === id);
        if (!dev) return;
        dev.x = NetSim.DeviceFactory.snapCoord(orig.x + dxWs);
        dev.y = NetSim.DeviceFactory.snapCoord(orig.y + dyWs);

        const node = document.querySelector(`.ws-device-node[data-device-id="${id}"]`);
        if (node) {
          node.classList.add("dragging");
          node.setAttribute("transform", `translate(${dev.x}, ${dev.y})`);
        }
      });

      NetSim.Connections.renderAll();
      return true;
    },

    endDeviceDrag(e) {
      if (!this.dragState || this.dragState.pointerId !== e.pointerId) return false;
      const wasMoved = this.dragState.moved;
      const deselectId = this.dragState.deselectCandidateId;
      this.dragState = null;

      document.querySelectorAll(".ws-device-node.dragging").forEach((n) => n.classList.remove("dragging"));
      if (wasMoved) {
        this.lastTapTime = 0;
        this.lastTapDeviceId = null;
        NetSim.State.project.dirty = true;
        NetSim.Connections.renderAll();
      } else if (deselectId) {
        this.toggleSelection(deselectId);
      }
      return wasMoved;
    },

    renderAll() {
      const layer = document.getElementById("layer-devices");
      if (!layer) return;

      const selectedSet = new Set(NetSim.State.selectedIds);
      const pendingSourceId = NetSim.State.ui.pendingLink
        ? NetSim.State.ui.pendingLink.fromDeviceId
        : NetSim.State.ui.pendingPduFromId;
      const showLabels = NetSim.State.ui.showLabels;
      const showPorts = NetSim.State.ui.showPortLabels;
      const svgNS = "http://www.w3.org/2000/svg";

      layer.innerHTML = "";

      NetSim.State.devices.forEach((dev) => {
        const spec = NetSim.DeviceCatalog.findDeviceSpec(dev.type);
        if (!spec) return;

        const isSelected = selectedSet.has(dev.id);
        const isSource = pendingSourceId === dev.id;

        const g = document.createElementNS(svgNS, "g");
        g.setAttribute(
          "class",
          `ws-device-node${isSelected ? " selected" : ""}${isSource ? " cable-source" : ""}`
        );
        g.setAttribute("transform", `translate(${dev.x}, ${dev.y})`);
        g.dataset.deviceId = dev.id;

        const hitBox = document.createElementNS(svgNS, "rect");
        hitBox.setAttribute("class", "node-hit-box");
        hitBox.setAttribute("x", "-34");
        hitBox.setAttribute("y", "-26");
        hitBox.setAttribute("width", "68");
        hitBox.setAttribute("height", "54");
        hitBox.setAttribute("rx", "8");
        g.appendChild(hitBox);

        const iconGroup = document.createElementNS(svgNS, "g");
        iconGroup.setAttribute("transform", "translate(-24, -18)");
        iconGroup.appendChild(this.parseSvgFragment(spec.svg));
        g.appendChild(iconGroup);

        if (showPorts) {
          const activeLinks = dev.interfaces.filter((i) => i.linkUp).length;
          const totalLinks = dev.interfaces.filter((i) => i.connectedTo).length;
          const badgeColor = totalLinks === 0 ? "#94A3B8" : activeLinks > 0 ? "#16A34A" : "#DC2626";

          const portDot = document.createElementNS(svgNS, "circle");
          portDot.setAttribute("cx", "24");
          portDot.setAttribute("cy", "-21");
          portDot.setAttribute("r", "3.5");
          portDot.setAttribute("fill", badgeColor);
          portDot.setAttribute("stroke", "#FFFFFF");
          portDot.setAttribute("stroke-width", "1.1");
          g.appendChild(portDot);
        }

        if (showLabels) {
          const nameText = document.createElementNS(svgNS, "text");
          nameText.setAttribute("class", "ws-device-label");
          nameText.setAttribute("x", "0");
          nameText.setAttribute("y", "34");
          nameText.textContent = dev.name;
          g.appendChild(nameText);

          const ip = NetSim.NetworkServices.getPrimaryIp(dev);
          const modelText = document.createElementNS(svgNS, "text");
          modelText.setAttribute("class", "ws-device-sublabel");
          modelText.setAttribute("x", "0");
          modelText.setAttribute("y", "46");
          modelText.textContent = ip || dev.model;
          g.appendChild(modelText);
        }

        g.addEventListener("pointerdown", (e) => {
          if (this.shouldBypassNodeEvents()) return;

          e.stopPropagation();
          NetSim.UI.closeAllDropdowns();
          NetSim.UI.closeContextMenu();

          if (NetSim.State.ui.activeTool === "delete") {
            this.deleteDeviceById(dev.id);
            NetSim.Notify.show(`${dev.name} dihapus.`, "info", 1500);
            return;
          }

          if (NetSim.State.ui.activeTool === "simple-pdu") {
            NetSim.Simulation.handleDeviceTapForPdu(dev.id);
            return;
          }

          if (NetSim.State.ui.armedCableType) {
            NetSim.Connections.handleDeviceTap(dev.id);
            return;
          }

          const now = Date.now();
          if (this.lastTapDeviceId === dev.id && now - this.lastTapTime < 360) {
            if (e.cancelable) e.preventDefault();
            this.lastTapTime = 0;
            this.lastTapDeviceId = null;
            this.dragState = null;
            clearTimeout(this.longPressTimer);
            this.openDeviceInspector(dev.id);
            return;
          }
          this.lastTapTime = now;
          this.lastTapDeviceId = dev.id;

          this.startDeviceDrag(dev.id, e);

          clearTimeout(this.longPressTimer);
          this.longPressTimer = setTimeout(() => {
            if (!this.dragState || !this.dragState.moved) {
              this.dragState = null;
              NetSim.UI.openDeviceContextMenu(dev.id, e.clientX, e.clientY);
            }
          }, 520);
        });

        g.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.selectOnly(dev.id);
          NetSim.UI.openDeviceContextMenu(dev.id, e.clientX, e.clientY);
        });

        layer.appendChild(g);
      });
    }
  };

  /* ========================================================================
     8. NOTIFICATION & MODAL UI SERVICES
     ======================================================================== */
  NetSim.Notify = {
    show(message, type = "info", duration = 2600) {
      const container = document.getElementById("toast-container");
      if (!container) return;
      const toast = document.createElement("div");
      toast.className = `toast ${type}`;
      toast.textContent = message;
      container.appendChild(toast);
      setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transition = "opacity 0.2s ease";
        setTimeout(() => toast.remove(), 220);
      }, duration);
    }
  };

  NetSim.Modal = {
    openedAt: 0,

    open({ title, bodyHTML, footerButtons = [] }) {
      const backdrop = document.getElementById("modal-backdrop");
      const titleEl = document.getElementById("modal-title");
      const bodyEl = document.getElementById("modal-body");
      const footerEl = document.getElementById("modal-footer");

      titleEl.textContent = title;
      bodyEl.innerHTML = bodyHTML;
      footerEl.innerHTML = "";

      if (footerButtons.length === 0) {
        footerButtons = [{ label: "Tutup", variant: "btn-primary", onClick: () => NetSim.Modal.close() }];
      }

      footerButtons.forEach((btnCfg) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `btn ${btnCfg.variant || "btn-ghost"}`;
        btn.textContent = btnCfg.label;
        btn.addEventListener("click", () => {
          if (Date.now() - NetSim.Modal.openedAt < 260) return;
          if (typeof btnCfg.onClick === "function") btnCfg.onClick();
        });
        footerEl.appendChild(btn);
      });

      this.openedAt = Date.now();
      backdrop.hidden = false;
    },

    close() {
      const backdrop = document.getElementById("modal-backdrop");
      if (backdrop) backdrop.hidden = true;
    }
  };

  /* ========================================================================
     9. WORKSPACE VIEWPORT ENGINE (PAN, ZOOM, PINCH & DRAG RELAY)
     ======================================================================== */
  NetSim.Viewport = {
    pointers: new Map(),
    isPanning: false,
    panMoved: false,
    panStartClient: { x: 0, y: 0 },
    panStartOffset: { x: 0, y: 0 },
    pinchStartDist: 0,
    pinchStartZoom: 1,

    init() {
      const stage = document.getElementById("canvas-stage");
      if (!stage) return;

      stage.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          const rect = stage.getBoundingClientRect();
          const cursorX = e.clientX - rect.left;
          const cursorY = e.clientY - rect.top;
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          this.zoomAt(NetSim.State.viewport.zoom * factor, cursorX, cursorY);
        },
        { passive: false }
      );

      stage.addEventListener("pointerdown", (e) => this.onPointerDown(e));
      window.addEventListener("pointermove", (e) => this.onPointerMove(e));
      window.addEventListener("pointerup", (e) => this.onPointerUp(e));
      window.addEventListener("pointercancel", (e) => this.onPointerUp(e));

      stage.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        NetSim.UI.openWorkspaceContextMenu(e.clientX, e.clientY);
      });

      this.applyTransform();
    },

    screenToWorkspace(clientX, clientY) {
      const stage = document.getElementById("canvas-stage");
      const rect = stage.getBoundingClientRect();
      const { panX, panY, zoom } = NetSim.State.viewport;
      return {
        x: Math.round((clientX - rect.left - panX) / zoom),
        y: Math.round((clientY - rect.top - panY) / zoom)
      };
    },

    onPointerDown(e) {
      if (e.target.closest("button, input, select, textarea, .empty-card, .floating-zoom-controls")) {
        return;
      }

      NetSim.UI.closeAllDropdowns();
      NetSim.UI.closeContextMenu();

      const stage = document.getElementById("canvas-stage");
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      const isPrimaryAction = e.pointerType === "touch" || e.button === 0 || e.button === -1;

      if (NetSim.State.ui.armedDeviceType && this.pointers.size === 1 && isPrimaryAction) {
        const wsPt = this.screenToWorkspace(e.clientX, e.clientY);
        NetSim.Workspace.placeDeviceFromCatalog(NetSim.State.ui.armedDeviceType, wsPt.x, wsPt.y);
        this.pointers.delete(e.pointerId);
        return;
      }

      if (NetSim.State.ui.activeTool === "note" && this.pointers.size === 1 && isPrimaryAction) {
        const wsPt = this.screenToWorkspace(e.clientX, e.clientY);
        NetSim.Workspace.promptAddNote(wsPt.x, wsPt.y);
        this.pointers.delete(e.pointerId);
        return;
      }

      if (this.pointers.size === 2) {
        NetSim.Workspace.dragState = null;
        const pts = Array.from(this.pointers.values());
        this.pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.pinchStartZoom = NetSim.State.viewport.zoom;
        this.isPanning = false;
        return;
      }

      const isBackground =
        e.target.id === "network-svg" ||
        e.target.id === "layer-grid" ||
        Boolean(e.target.closest("#layer-physical"));

      if (
        this.pointers.size === 1 &&
        (NetSim.State.ui.activeTool === "move" || e.button === 1 || (isBackground && NetSim.State.ui.activeTool === "select"))
      ) {
        this.isPanning = true;
        this.panMoved = false;
        this.panStartClient = { x: e.clientX, y: e.clientY };
        this.panStartOffset = {
          x: NetSim.State.viewport.panX,
          y: NetSim.State.viewport.panY
        };
        stage.classList.add("cursor-grabbing");
      }
    },

    onPointerMove(e) {
      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      const stage = document.getElementById("canvas-stage");
      if (stage) {
        const wsPt = this.screenToWorkspace(e.clientX, e.clientY);
        const coordsEl = document.getElementById("hud-coords");
        if (coordsEl) {
          coordsEl.textContent = `X: ${wsPt.x}, Y: ${wsPt.y}`;
        }

        if (NetSim.State.ui.pendingLink) {
          NetSim.Connections.updatePreviewLine(wsPt.x, wsPt.y);
        }
      }

      if (NetSim.Workspace.handleDeviceDragMove(e)) {
        return;
      }

      if (this.pointers.size === 2 && this.pinchStartDist > 0 && stage) {
        const pts = Array.from(this.pointers.values());
        const currentDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const rect = stage.getBoundingClientRect();
        const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
        const nextZoom = this.pinchStartZoom * (currentDist / this.pinchStartDist);
        this.zoomAt(nextZoom, midX, midY);
        return;
      }

      if (this.isPanning && this.pointers.size === 1) {
        const dx = e.clientX - this.panStartClient.x;
        const dy = e.clientY - this.panStartClient.y;
        if (Math.hypot(dx, dy) > 4) this.panMoved = true;
        NetSim.State.viewport.panX = this.panStartOffset.x + dx;
        NetSim.State.viewport.panY = this.panStartOffset.y + dy;
        this.applyTransform();
      }
    },

    onPointerUp(e) {
      clearTimeout(NetSim.Workspace.longPressTimer);
      NetSim.Workspace.endDeviceDrag(e);

      if (this.isPanning && !this.panMoved && NetSim.State.ui.activeTool === "select") {
        NetSim.Workspace.clearSelection();
      }

      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) {
        this.pinchStartDist = 0;
      }
      if (this.pointers.size === 0) {
        this.isPanning = false;
        const stage = document.getElementById("canvas-stage");
        if (stage) stage.classList.remove("cursor-grabbing");
      }
    },

    zoomAt(targetZoom, pivotX, pivotY) {
      const vp = NetSim.State.viewport;
      const clamped = Math.min(vp.maxZoom, Math.max(vp.minZoom, Number(targetZoom.toFixed(2))));
      const scaleRatio = clamped / vp.zoom;

      vp.panX = pivotX - (pivotX - vp.panX) * scaleRatio;
      vp.panY = pivotY - (pivotY - vp.panY) * scaleRatio;
      vp.zoom = clamped;
      this.applyTransform();
    },

    zoomStep(delta) {
      const stage = document.getElementById("canvas-stage");
      const rect = stage.getBoundingClientRect();
      this.zoomAt(NetSim.State.viewport.zoom + delta, rect.width / 2, rect.height / 2);
    },

    fitToScreen() {
      NetSim.State.viewport.panX = 0;
      NetSim.State.viewport.panY = 0;
      NetSim.State.viewport.zoom = 1;
      this.applyTransform();
      NetSim.Notify.show("Workspace disesuaikan ke layar (100%)", "info", 1600);
    },

    applyTransform() {
      const vpEl = document.getElementById("workspace-viewport");
      const hudZoom = document.getElementById("hud-zoom");
      const { panX, panY, zoom } = NetSim.State.viewport;

      if (vpEl) {
        vpEl.setAttribute("transform", `translate(${panX}, ${panY}) scale(${zoom})`);
      }
      if (hudZoom) {
        hudZoom.textContent = `${Math.round(zoom * 100)}%`;
      }
    }
  };

  /* ========================================================================
     10. USER INTERFACE & INTERACTION CONTROLLER
     ======================================================================== */
  NetSim.UI = {
    paletteTapTime: 0,
    paletteTapId: null,
    contextMenuOpenedAt: 0,

    init() {
      this.bindMenuBar();
      this.bindToolbarAndActions();
      this.bindWorkspaceTabs();
      this.bindDevicePanel();
      this.bindSimulationPanel();
      this.bindModalControls();
      this.bindKeyboardShortcuts();

      this.renderDevicePalette("network");
      this.syncStatusBar();
    },

    bindMenuBar() {
      const triggers = document.querySelectorAll(".menu-trigger");
      triggers.forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const menuKey = btn.dataset.menu;
          const dropdown = document.getElementById(`menu-${menuKey}`);
          const wasOpen = dropdown.classList.contains("open");
          this.closeAllDropdowns();
          this.closeContextMenu();

          if (!wasOpen) {
            const rect = btn.getBoundingClientRect();
            dropdown.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 235))}px`;
            dropdown.classList.add("open");
            btn.classList.add("open");
            btn.setAttribute("aria-expanded", "true");
          }
        });
      });

      document.addEventListener("click", () => {
        this.closeAllDropdowns();
        if (Date.now() - this.contextMenuOpenedAt > 360) {
          this.closeContextMenu();
        }
      });
    },

    closeAllDropdowns() {
      document.querySelectorAll(".menu-dropdown.open").forEach((el) => el.classList.remove("open"));
      document.querySelectorAll(".menu-trigger.open").forEach((el) => {
        el.classList.remove("open");
        el.setAttribute("aria-expanded", "false");
      });
    },

    bindToolbarAndActions() {
      document.querySelectorAll("[data-tool]").forEach((btn) => {
        btn.addEventListener("click", () => {
          NetSim.Workspace.disarmPlacement();
          NetSim.Connections.disarmCable();
          this.setActiveTool(btn.dataset.tool);
        });
      });

      document.addEventListener("click", (e) => {
        const actionEl = e.target.closest("[data-action]");
        if (!actionEl) return;
        const action = actionEl.dataset.action;
        this.closeAllDropdowns();
        this.closeContextMenu();
        this.handleAction(action, actionEl);
      });

      const sbProject = document.getElementById("sb-project");
      if (sbProject) {
        sbProject.addEventListener("click", () => this.promptRenameProject());
      }
    },

    setActiveTool(toolName) {
      NetSim.State.ui.activeTool = toolName;
      if (toolName !== "simple-pdu") {
        NetSim.Simulation.resetPendingPdu();
      }

      document.querySelectorAll("[data-tool]").forEach((btn) => {
        const active = btn.dataset.tool === toolName;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
      });

      const stage = document.getElementById("canvas-stage");
      const banner = document.getElementById("placement-banner");
      const textEl = document.getElementById("placement-banner-text");

      stage.classList.remove("cursor-grab", "cursor-crosshair");
      if (toolName === "move") stage.classList.add("cursor-grab");
      if (
        toolName === "note" ||
        toolName === "simple-pdu" ||
        NetSim.State.ui.armedDeviceType ||
        NetSim.State.ui.armedCableType
      ) {
        stage.classList.add("cursor-crosshair");
      }

      if (toolName === "simple-pdu") {
        NetSim.Workspace.clearSelection();
        if (textEl) textEl.textContent = "Simple PDU: Tap perangkat SUMBER";
        if (banner) banner.hidden = false;
      } else if (toolName === "note") {
        NetSim.Workspace.clearSelection();
        if (textEl) textEl.textContent = "Note Tool: Tap kanvas untuk menambah catatan";
        if (banner) banner.hidden = false;
      } else if (banner && !NetSim.State.ui.armedDeviceType && !NetSim.State.ui.armedCableType) {
        banner.hidden = true;
      }

      const labelMap = {
        select: "Select / Drag",
        move: "Pan Workspace",
        delete: "Delete",
        note: "Add Note",
        "simple-pdu": "Simple PDU"
      };
      const hudTool = document.getElementById("hud-tool");
      if (hudTool) {
        hudTool.innerHTML = `Tool: <strong>${labelMap[toolName] || toolName}</strong>`;
      }
    },

    bindWorkspaceTabs() {
      document.querySelectorAll(".ws-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          const mode = tab.dataset.wsMode;
          NetSim.State.ui.workspaceMode = mode;

          document.querySelectorAll(".ws-tab").forEach((t) => {
            const isActive = t.dataset.wsMode === mode;
            t.classList.toggle("active", isActive);
            t.setAttribute("aria-selected", String(isActive));
          });

          const physicalLayer = document.getElementById("layer-physical");
          if (physicalLayer) {
            physicalLayer.style.display = mode === "physical" ? "block" : "none";
          }

          this.syncStatusBar();
          NetSim.Notify.show(`Beralih ke ${mode.toUpperCase()} Workspace`, "info", 1500);
        });
      });
    },

    bindDevicePanel() {
      document.querySelectorAll(".cat-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          this.switchPaletteCategory(tab.dataset.category);
        });
      });
    },

    switchPaletteCategory(category) {
      NetSim.State.ui.selectedCategory = category;
      document.querySelectorAll(".cat-tab").forEach((t) => {
        const active = t.dataset.category === category;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      this.renderDevicePalette(category);
    },

    renderDevicePalette(category) {
      const palette = document.getElementById("device-palette");
      const countEl = document.getElementById("device-cat-count");
      const items = NetSim.DeviceCatalog[category] || [];

      if (countEl) {
        countEl.textContent = `${items.length} items`;
      }

      palette.innerHTML = "";
      items.forEach((item) => {
        const card = document.createElement("div");
        card.className = "device-card";
        if (NetSim.State.ui.armedDeviceType === item.id || NetSim.State.ui.armedCableType === item.id) {
          card.classList.add("selected");
        }
        card.setAttribute("role", "listitem");
        card.setAttribute("tabindex", "0");
        card.dataset.catalogId = item.id;
        card.dataset.category = category;

        card.innerHTML = `
          <div class="device-icon-box">${item.svg}</div>
          <div class="device-card-name">${item.name}</div>
          <div class="device-card-model">${item.model}</div>
        `;

        card.addEventListener("click", () => {
          const now = Date.now();
          const isDoubleTap = this.paletteTapId === item.id && now - this.paletteTapTime < 380;
          this.paletteTapId = item.id;
          this.paletteTapTime = now;

          if (category === "connections") {
            NetSim.Connections.armCable(item.id);
            return;
          }

          if (isDoubleTap) {
            this.paletteTapTime = 0;
            NetSim.Workspace.placeDeviceAtViewportCenter(item.id);
            return;
          }

          palette.querySelectorAll(".device-card").forEach((c) => c.classList.remove("selected"));
          card.classList.add("selected");
          NetSim.Workspace.armPlacement(item.id);
        });

        palette.appendChild(card);
      });
    },

    bindSimulationPanel() {
      document.querySelectorAll(".mode-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const mode = btn.dataset.simMode;
          NetSim.State.ui.simMode = mode;
          document.querySelectorAll(".mode-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.simMode === mode);
          });
          this.syncStatusBar();
          NetSim.Notify.show(`Simulation Engine: ${mode.toUpperCase()} Mode`, "info", 1500);
        });
      });

      document.querySelectorAll(".sim-subtab").forEach((tab) => {
        tab.addEventListener("click", () => {
          const target = tab.dataset.simTab;
          NetSim.State.ui.simSubTab = target;

          document.querySelectorAll(".sim-subtab").forEach((t) => {
            t.classList.toggle("active", t.dataset.simTab === target);
          });
          document.querySelectorAll(".sim-view").forEach((v) => {
            v.classList.toggle("active", v.id === `sim-view-${target}`);
          });
        });
      });
    },

    bindModalControls() {
      const backdrop = document.getElementById("modal-backdrop");
      const closeBtn = document.getElementById("modal-close-btn");

      closeBtn.addEventListener("click", () => NetSim.Modal.close());
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop && Date.now() - NetSim.Modal.openedAt > 260) {
          NetSim.Modal.close();
        }
      });
    },

    openWorkspaceContextMenu(clientX, clientY) {
      const menu = document.getElementById("context-menu");
      menu.innerHTML = `
        <button type="button" class="dropdown-entry" data-action="quick-auto-connect"><span>Auto-Connect Cable</span><kbd>C</kbd></button>
        <button type="button" class="dropdown-entry" data-action="load-sample-topology"><span>Load Starter Topology</span></button>
        <button type="button" class="dropdown-entry" data-action="fit-screen"><span>Fit Workspace to Screen</span><kbd>0</kbd></button>
        <div class="dropdown-divider"></div>
        <button type="button" class="dropdown-entry" data-action="open-diagnostics"><span>Run QA Diagnostics</span><kbd>F9</kbd></button>
      `;
      this.positionContextMenu(menu, clientX, clientY);
    },

    openDeviceContextMenu(deviceId, clientX, clientY) {
      const dev = NetSim.State.devices.find((d) => d.id === deviceId);
      if (!dev) return;

      const menu = document.getElementById("context-menu");
      menu.innerHTML = `
        <div style="padding:5px 14px;font-size:11px;font-weight:700;color:#2878D0;border-bottom:1px solid #DCE2EA;">${escapeHtml(dev.name)} (${escapeHtml(dev.model)})</div>
        <button type="button" class="dropdown-entry" data-action="ctx-inspect" data-target-id="${dev.id}"><span>Config &amp; Ports / IP</span></button>
        <button type="button" class="dropdown-entry" data-action="ctx-cli" data-target-id="${dev.id}"><span>Open IOS CLI</span></button>
        <button type="button" class="dropdown-entry" data-action="ctx-connect-from" data-target-id="${dev.id}"><span>Connect Cable From Here</span></button>
        <button type="button" class="dropdown-entry" data-action="ctx-rename" data-target-id="${dev.id}"><span>Rename Device</span></button>
        <button type="button" class="dropdown-entry" data-action="ctx-duplicate" data-target-id="${dev.id}"><span>Duplicate</span><kbd>Ctrl+D</kbd></button>
        <div class="dropdown-divider"></div>
        <button type="button" class="dropdown-entry danger-text" data-action="ctx-delete" data-target-id="${dev.id}"><span>Delete Device</span><kbd>Del</kbd></button>
      `;
      this.positionContextMenu(menu, clientX, clientY);
    },

    positionContextMenu(menu, clientX, clientY) {
      const left = Math.min(clientX, window.innerWidth - 210);
      const top = Math.min(clientY, window.innerHeight - 210);
      menu.style.left = `${Math.max(8, left)}px`;
      menu.style.top = `${Math.max(8, top)}px`;
      this.contextMenuOpenedAt = Date.now();
      menu.hidden = false;
    },

    closeContextMenu() {
      const menu = document.getElementById("context-menu");
      if (menu) menu.hidden = true;
    },

    syncStatusBar() {
      const projEl = document.getElementById("project-name-display");
      const devEl = document.getElementById("sb-devices");
      const linkEl = document.getElementById("sb-links");
      const modeEl = document.getElementById("sb-mode");

      if (projEl) {
        projEl.textContent = NetSim.State.project.name + (NetSim.State.project.dirty ? "*" : "");
      }
      if (devEl) {
        devEl.innerHTML = `Devices: <strong>${NetSim.State.devices.length}</strong>`;
      }
      if (linkEl) {
        linkEl.innerHTML = `Connections: <strong>${NetSim.State.connections.length}</strong>`;
      }
      if (modeEl) {
        const ws = NetSim.State.ui.workspaceMode === "logical" ? "Logical" : "Physical";
        const sim = NetSim.State.ui.simMode === "realtime" ? "Realtime" : "Simulation";
        modeEl.innerHTML = `Mode: <strong>${ws} • ${sim}</strong>`;
      }
    },

    promptRenameProject() {
      NetSim.Modal.open({
        title: "Rename Project",
        bodyHTML: `
          <label style="display:block;font-weight:600;margin-bottom:6px;">Nama File Project (.netsim)</label>
          <input type="text" id="input-project-name" value="${escapeHtml(NetSim.State.project.name)}"
            style="width:100%;padding:8px 10px;border:1px solid #DCE2EA;border-radius:5px;" />
        `,
        footerButtons: [
          { label: "Batal", variant: "btn-ghost", onClick: () => NetSim.Modal.close() },
          {
            label: "Simpan Nama",
            variant: "btn-primary",
            onClick: () => {
              const val = document.getElementById("input-project-name").value.trim();
              if (val) {
                NetSim.State.project.name = val.endsWith(".netsim") ? val : `${val}.netsim`;
                this.syncStatusBar();
                NetSim.Notify.show("Nama project diperbarui.", "success");
              }
              NetSim.Modal.close();
            }
          }
        ]
      });
    },

    openImportTopologyModal() {
      NetSim.Modal.open({
        title: "Import Topology (.netsim / JSON)",
        bodyHTML: `
          <p style="margin-bottom:8px;color:#5C6C84;font-size:12px;">Tempelkan isi JSON project <code>.netsim</code> di bawah ini untuk memuat topologi:</p>
          <textarea id="import-json-textarea" placeholder='{"devices":[],"connections":[]}' style="width:100%;height:170px;font-family:monospace;font-size:11px;padding:8px;border:1px solid #DCE2EA;border-radius:5px;"></textarea>
        `,
        footerButtons: [
          { label: "Batal", variant: "btn-ghost", onClick: () => NetSim.Modal.close() },
          {
            label: "Muat Topologi",
            variant: "btn-primary",
            onClick: () => {
              try {
                const raw = document.getElementById("import-json-textarea").value;
                const parsed = JSON.parse(raw);
                NetSim.History.push();
                NetSim.State.devices = Array.isArray(parsed.devices) ? parsed.devices : [];
                NetSim.State.connections = Array.isArray(parsed.connections) ? parsed.connections : [];
                NetSim.State.notes = Array.isArray(parsed.notes) ? parsed.notes : [];
                if (parsed.project && parsed.project.name) {
                  NetSim.State.project.name = parsed.project.name;
                }
                NetSim.State.project.dirty = false;
                if (NetSim.State.devices.length > 0 || NetSim.State.notes.length > 0) NetSim.Workspace.hideEmptyState();
                NetSim.Connections.recalculateAllLinks();
                NetSim.Workspace.renderAll();
                NetSim.Workspace.renderNotes();
                this.syncStatusBar();
                NetSim.Modal.close();
                NetSim.Notify.show("Topologi berhasil diimpor!", "success", 2000);
              } catch (_e) {
                NetSim.Notify.show("Format JSON tidak valid.", "error", 2200);
              }
            }
          }
        ]
      });
    },

    exportTopologyFile(extension = "netsim") {
      const payload = {
        app: "NETSIM YANZ STUDIO",
        version: NetSim.State.version,
        exportedAt: new Date().toISOString(),
        project: NetSim.State.project,
        devices: NetSim.State.devices,
        connections: NetSim.State.connections,
        notes: NetSim.State.notes
      };
      const jsonStr = JSON.stringify(payload, null, 2);
      const baseName = NetSim.State.project.name.replace(/\.(netsim|json)$/i, "");
      const fileName = `${baseName}.${extension}`;

      try {
        const blob = new Blob([jsonStr], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        NetSim.State.project.dirty = false;
        this.syncStatusBar();
        NetSim.Notify.show(`Project diekspor ke ${fileName}`, "success", 2200);
      } catch (_err) {
        NetSim.Modal.open({
          title: `Export ${fileName}`,
          bodyHTML: `<textarea readonly style="width:100%;height:220px;font-family:monospace;font-size:11px;padding:8px;border:1px solid #DCE2EA;border-radius:5px;">${escapeHtml(jsonStr)}</textarea>`
        });
      }
    },

    openSubnetCalculatorModal() {
      NetSim.Modal.open({
        title: "IPv4 Subnet Calculator",
        bodyHTML: `
          <div style="display:flex;gap:8px;margin-bottom:10px;">
            <input type="text" id="subnet-cidr-input" value="192.168.10.0/24" placeholder="192.168.1.0/24"
              style="flex:1;padding:7px 10px;border:1px solid #DCE2EA;border-radius:5px;font-family:monospace;" />
            <button type="button" class="btn btn-primary" id="btn-calc-subnet">Hitung</button>
          </div>
          <div id="subnet-calc-result" class="prop-grid"></div>
        `
      });

      const compute = () => {
        const raw = (document.getElementById("subnet-cidr-input").value || "").trim();
        const resEl = document.getElementById("subnet-calc-result");
        const match = raw.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
        if (!match) {
          resEl.innerHTML = `<div style="grid-column:1/-1;color:#DC2626;">Format harus IPv4/CIDR, contoh: <code>192.168.10.0/24</code></div>`;
          return;
        }
        const octets = [1, 2, 3, 4].map((i) => Number(match[i]));
        const prefix = Number(match[5]);
        if (octets.some((o) => o > 255) || prefix < 0 || prefix > 32) {
          resEl.innerHTML = `<div style="grid-column:1/-1;color:#DC2626;">Nilai IP atau prefix (/0–/32) tidak valid.</div>`;
          return;
        }

        const ipInt = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
        const maskInt = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
        const netInt = (ipInt & maskInt) >>> 0;
        const bcastInt = (netInt | (~maskInt >>> 0)) >>> 0;
        const toIp = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
        const usable = prefix >= 31 ? (prefix === 32 ? 1 : 2) : Math.pow(2, 32 - prefix) - 2;

        resEl.innerHTML = `
          <div class="prop-box"><span>Network Address</span><strong>${toIp(netInt)}/${prefix}</strong></div>
          <div class="prop-box"><span>Subnet Mask</span><strong>${toIp(maskInt)}</strong></div>
          <div class="prop-box"><span>Broadcast Address</span><strong>${toIp(bcastInt)}</strong></div>
          <div class="prop-box"><span>Usable Hosts</span><strong>${usable.toLocaleString("id-ID")}</strong></div>
          <div class="prop-box"><span>First Host</span><strong>${prefix >= 31 ? toIp(netInt) : toIp(netInt + 1)}</strong></div>
          <div class="prop-box"><span>Last Host</span><strong>${prefix >= 31 ? toIp(bcastInt) : toIp(bcastInt - 1)}</strong></div>
        `;
      };

      compute();
      document.getElementById("btn-calc-subnet").addEventListener("click", compute);
    },

    openCliReferenceModal() {
      NetSim.Modal.open({
        title: "IOS CLI Command Reference",
        bodyHTML: `
          <table class="event-table">
            <thead><tr><th>Perintah IOS</th><th>Fungsi</th></tr></thead>
            <tbody>
              <tr><td><code>enable</code></td><td>Masuk ke Privileged EXEC Mode</td></tr>
              <tr><td><code>hostname R1</code></td><td>Mengubah nama perangkat</td></tr>
              <tr><td><code>int gig0/0</code></td><td>Memilih interface GigabitEthernet0/0</td></tr>
              <tr><td><code>ip address 192.168.1.1 255.255.255.0</code></td><td>Mengatur IPv4 dan Subnet Mask interface</td></tr>
              <tr><td><code>no shutdown</code></td><td>Mengaktifkan port (Admin UP)</td></tr>
              <tr><td><code>show ip int brief</code></td><td>Menampilkan ringkasan status port &amp; IP</td></tr>
              <tr><td><code>ping 192.168.1.10</code></td><td>Uji konektivitas ICMP</td></tr>
            </tbody>
          </table>
        `
      });
    },

    handleAction(action, el = null) {
      switch (action) {
        case "undo-action":
          NetSim.History.undo();
          break;
        case "redo-action":
          NetSim.History.redo();
          break;
        case "import-project":
          this.openImportTopologyModal();
          break;
        case "zoom-in":
          NetSim.Viewport.zoomStep(0.15);
          break;
        case "zoom-out":
          NetSim.Viewport.zoomStep(-0.15);
          break;
        case "fit-screen":
          NetSim.Viewport.fitToScreen();
          break;
        case "cancel-placement":
          NetSim.Workspace.disarmPlacement();
          NetSim.Connections.disarmCable();
          this.setActiveTool("select");
          break;
        case "quick-auto-connect":
          this.switchPaletteCategory("connections");
          NetSim.Connections.armCable("auto-connect");
          break;
        case "clear-all-links":
          NetSim.Connections.clearAllLinks();
          break;
        case "toggle-multi-mode": {
          NetSim.State.ui.multiSelectMode = !NetSim.State.ui.multiSelectMode;
          const btn = document.getElementById("btn-multi-select");
          if (btn) btn.classList.toggle("active", NetSim.State.ui.multiSelectMode);
          NetSim.Notify.show(`Multi-Select Mode: ${NetSim.State.ui.multiSelectMode ? "ON" : "OFF"}`, "info", 1500);
          break;
        }
        case "select-all":
          NetSim.Workspace.selectAll();
          break;
        case "clear-selection":
          NetSim.Workspace.clearSelection();
          break;
        case "duplicate-selected":
          NetSim.Workspace.duplicateSelected();
          break;
        case "delete-selected":
          NetSim.Workspace.deleteSelected();
          break;
        case "inspect-selected": {
          const firstId = NetSim.State.selectedIds[0];
          if (firstId) NetSim.Workspace.openDeviceInspector(firstId);
          break;
        }
        case "rename-selected": {
          const firstId = NetSim.State.selectedIds[0];
          if (firstId) NetSim.Workspace.openRenameModal(firstId);
          break;
        }
        case "ctx-inspect":
          if (el && el.dataset.targetId) NetSim.Workspace.openDeviceInspector(el.dataset.targetId, "ports");
          break;
        case "ctx-cli":
          if (el && el.dataset.targetId) NetSim.Workspace.openDeviceInspector(el.dataset.targetId, "cli");
          break;
        case "ctx-connect-from":
          if (el && el.dataset.targetId) {
            this.switchPaletteCategory("connections");
            NetSim.Connections.armCable("auto-connect");
            NetSim.Connections.handleDeviceTap(el.dataset.targetId);
          }
          break;
        case "ctx-rename":
          if (el && el.dataset.targetId) NetSim.Workspace.openRenameModal(el.dataset.targetId);
          break;
        case "ctx-duplicate":
          if (el && el.dataset.targetId) {
            NetSim.Workspace.selectOnly(el.dataset.targetId);
            NetSim.Workspace.duplicateSelected();
          }
          break;
        case "ctx-delete":
          if (el && el.dataset.targetId) {
            NetSim.Workspace.deleteDeviceById(el.dataset.targetId);
            NetSim.Notify.show("Perangkat dihapus.", "info", 1500);
          }
          break;
        case "load-sample-topology":
          NetSim.Workspace.loadStarterTopology();
          break;
        case "save-project":
          this.exportTopologyFile("netsim");
          break;
        case "export-json":
          this.exportTopologyFile("json");
          break;
        case "ext-subnet-calc":
          this.openSubnetCalculatorModal();
          break;
        case "ext-cli-reference":
          this.openCliReferenceModal();
          break;
        case "reset-workspace":
        case "new-project":
          if (NetSim.State.devices.length > 0 || NetSim.State.connections.length > 0 || NetSim.State.notes.length > 0) {
            NetSim.History.push();
          }
          NetSim.Connections.disarmCable();
          NetSim.Workspace.disarmPlacement();
          NetSim.State.devices = [];
          NetSim.State.connections = [];
          NetSim.State.notes = [];
          NetSim.State.events = [];
          NetSim.State.selectedIds = [];
          NetSim.State.counters = {};
          NetSim.State.project.dirty = false;
          NetSim.Connections.renderAll();
          NetSim.Connections.syncLinksSummaryPanel();
          NetSim.Simulation.renderLogs();
          NetSim.Workspace.renderNotes();
          NetSim.Workspace.renderAll();
          NetSim.Workspace.updateSelectionUI();
          NetSim.Workspace.showEmptyState();
          this.syncStatusBar();
          NetSim.Notify.show("Workspace dibersihkan.", "info", 1600);
          break;
        case "toggle-grid": {
          NetSim.State.ui.showGrid = !NetSim.State.ui.showGrid;
          const grid = document.getElementById("layer-grid");
          const optLabel = document.getElementById("opt-grid-label");
          const hudGrid = document.getElementById("btn-hud-grid");
          if (grid) grid.style.display = NetSim.State.ui.showGrid ? "block" : "none";
          if (optLabel) optLabel.textContent = `${NetSim.State.ui.showGrid ? "✓" : "  "} Show Workspace Grid`;
          if (hudGrid) hudGrid.textContent = `Grid: ${NetSim.State.ui.showGrid ? "ON" : "OFF"}`;
          break;
        }
        case "toggle-snap": {
          NetSim.State.ui.snapToGrid = !NetSim.State.ui.snapToGrid;
          const optLabel = document.getElementById("opt-snap-label");
          if (optLabel) optLabel.textContent = `${NetSim.State.ui.snapToGrid ? "✓" : "  "} Snap to Grid (24px)`;
          NetSim.Notify.show(`Snap to Grid: ${NetSim.State.ui.snapToGrid ? "ON" : "OFF"}`, "info", 1500);
          break;
        }
        case "toggle-labels": {
          NetSim.State.ui.showLabels = !NetSim.State.ui.showLabels;
          const optLabel = document.getElementById("opt-labels-label");
          if (optLabel) optLabel.textContent = `${NetSim.State.ui.showLabels ? "✓" : "  "} Show Device Labels`;
          NetSim.Workspace.renderAll();
          break;
        }
        case "toggle-port-labels": {
          NetSim.State.ui.showPortLabels = !NetSim.State.ui.showPortLabels;
          const optLabel = document.getElementById("opt-ports-label");
          if (optLabel) optLabel.textContent = `${NetSim.State.ui.showPortLabels ? "✓" : "  "} Show Port Indicators`;
          NetSim.Workspace.renderAll();
          NetSim.Connections.renderAll();
          break;
        }
        case "toggle-device-panel":
          document.getElementById("device-panel").classList.toggle("hidden-panel");
          break;
        case "toggle-sim-panel": {
          const simPanel = document.getElementById("simulation-panel");
          if (window.innerWidth <= 768) {
            simPanel.classList.remove("hidden-panel");
            simPanel.classList.toggle("mobile-open");
          } else {
            simPanel.classList.remove("mobile-open");
            simPanel.classList.toggle("hidden-panel");
          }
          break;
        }
        case "dismiss-empty":
          NetSim.Workspace.hideEmptyState();
          break;
        case "tool-simple-pdu":
          NetSim.Workspace.disarmPlacement();
          NetSim.Connections.disarmCable();
          this.setActiveTool("simple-pdu");
          break;
        case "open-diagnostics":
          if (NetSim.Diagnostics && typeof NetSim.Diagnostics.openModal === "function") {
            NetSim.Diagnostics.openModal();
          }
          break;
        case "help-acode":
          NetSim.Modal.open({
            title: "Panduan Menjalankan di Acode Android",
            bodyHTML: `
              <ol style="padding-left:18px;display:flex;flex-direction:column;gap:8px;">
                <li><strong>Menaruh Perangkat:</strong> Ketuk 1x ikon perangkat di panel bawah lalu ketuk kanvas (atau ketuk 2x ikon untuk taruh di tengah).</li>
                <li><strong>Menggeser Perangkat:</strong> Sentuh dan geser perangkat di kanvas — kabel terhubung akan otomatis mengikuti posisi perangkat.</li>
                <li><strong>Menyambung Kabel:</strong> Ketuk tombol <strong>Connect</strong> di toolbar (atau tab <strong>Connections</strong>), lalu ketuk perangkat sumber dan perangkat tujuan.</li>
                <li><strong>Config, IP, VLAN &amp; CLI:</strong> Double-tap perangkat (atau tekan lama untuk menu) untuk mengatur IP, VLAN, DHCP, port ON/OFF, atau mengetik perintah IOS CLI.</li>
                <li><strong>Uji Ping (PDU):</strong> Ketuk <strong>PDU</strong> di toolbar, lalu ketuk perangkat sumber dan tujuan untuk melihat simulasi paket.</li>
              </ol>
            `
          });
          break;
        case "help-shortcuts":
          NetSim.Modal.open({
            title: "Keyboard & Touch Shortcuts",
            bodyHTML: `
              <table class="event-table">
                <thead><tr><th>Shortcut / Gesture</th><th>Fungsi</th></tr></thead>
                <tbody>
                  <tr><td><code>V</code> / <code>M</code> / <code>C</code> / <code>X</code></td><td>Select / Pan / Auto-Connect / Delete</td></tr>
                  <tr><td><code>N</code> / <code>P</code></td><td>Place Note / Simple PDU Ping</td></tr>
                  <tr><td><code>Ctrl+Z</code> / <code>Ctrl+Y</code></td><td>Undo / Redo</td></tr>
                  <tr><td><code>Ctrl+A</code> / <code>Ctrl+D</code> / <code>Del</code></td><td>Select All / Duplicate / Delete Selected</td></tr>
                  <tr><td><code>+</code> / <code>-</code> / <code>0</code></td><td>Zoom In / Zoom Out / Fit to Screen</td></tr>
                  <tr><td><code>F9</code></td><td>Buka Diagnostic &amp; QA Report</td></tr>
                </tbody>
              </table>
            `
          });
          break;
        case "help-about":
          NetSim.Modal.open({
            title: "About NETSIM YANZ STUDIO",
            bodyHTML: `
              <p><strong>NETSIM YANZ STUDIO</strong> — Desktop-Style Network Simulation Application.</p>
              <p style="margin-top:8px;"><strong>Fitur:</strong> IPv4/Subnet/Gateway, VLAN &amp; MAC Table, ARP Table, DHCP Lease, IOS CLI, Undo/Redo, Import/Export &amp; Simple PDU Simulation.</p>
            `
          });
          break;
        default:
          NetSim.Notify.show(`Aksi "${action}" tidak dikenali.`, "info", 1800);
          break;
      }
    },

    bindKeyboardShortcuts() {
      document.addEventListener("keydown", (e) => {
        if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

        const modalOpen = !document.getElementById("modal-backdrop").hidden;

        if (e.key === "Escape") {
          NetSim.Workspace.disarmPlacement();
          NetSim.Connections.disarmCable();
          NetSim.Workspace.clearSelection();
          this.setActiveTool("select");
          this.closeAllDropdowns();
          this.closeContextMenu();
          NetSim.Modal.close();
          return;
        }

        if (modalOpen) return;

        if (e.key === "F9") {
          e.preventDefault();
          this.handleAction("open-diagnostics");
          return;
        }

        if (e.key === "Delete" || e.key === "Backspace") {
          if (NetSim.State.selectedIds.length > 0) {
            e.preventDefault();
            NetSim.Workspace.deleteSelected();
          }
          return;
        }

        const key = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && key === "z") {
          e.preventDefault();
          NetSim.History.undo();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && key === "y") {
          e.preventDefault();
          NetSim.History.redo();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && key === "a") {
          e.preventDefault();
          NetSim.Workspace.selectAll();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && key === "d") {
          e.preventDefault();
          NetSim.Workspace.duplicateSelected();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && key === "s") {
          e.preventDefault();
          this.handleAction("save-project");
          return;
        }

        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          if (key === "v") this.setActiveTool("select");
          else if (key === "m") this.setActiveTool("move");
          else if (key === "c") this.handleAction("quick-auto-connect");
          else if (key === "x") this.setActiveTool("delete");
          else if (key === "n") this.setActiveTool("note");
          else if (key === "p") this.setActiveTool("simple-pdu");
          else if (key === "g") this.handleAction("toggle-grid");
          else if (key === "s") this.handleAction("toggle-snap");
          else if (key === "l") this.handleAction("toggle-labels");
          else if (key === "=" || key === "+") this.handleAction("zoom-in");
          else if (key === "-") this.handleAction("zoom-out");
          else if (key === "0") this.handleAction("fit-screen");
          else if (e.key === "?") this.handleAction("help-shortcuts");
        }
      });
    }
  };

  /* ========================================================================
     11. BOOTSTRAP APPLICATION (ACODE & ANDROID WEBVIEW SAFE)
     ======================================================================== */
  function ensureSvgNamespaces() {
    Object.keys(NetSim.DeviceCatalog).forEach((cat) => {
      const group = NetSim.DeviceCatalog[cat];
      if (!Array.isArray(group)) return;
      group.forEach((item) => {
        if (item.svg && !item.svg.includes("xmlns=")) {
          item.svg = item.svg.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
        }
      });
    });
  }

  function bootstrapNetSim() {
    ensureSvgNamespaces();
    NetSim.Viewport.init();
    NetSim.UI.init();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrapNetSim);
  } else {
    bootstrapNetSim();
  }

    /* ========================================================================
     12. QUICK RUN BAR (PING / PDU RUNNER & STATUS TRIGGER)
     ======================================================================== */
  NetSim.QuickRunner = {
    init() {
      this.injectControls();
      this.refreshDeviceSelectors();
    },

    injectControls() {
      const simViewPdu = document.getElementById("sim-view-pdu");
      if (simViewPdu && !document.getElementById("quick-pdu-runner")) {
        const box = document.createElement("div");
        box.id = "quick-pdu-runner";
        box.style.cssText =
          "padding:8px;margin-bottom:8px;background:#F7F9FC;border:1px solid #DCE2EA;border-radius:6px;display:flex;flex-direction:column;gap:6px;";
        box.innerHTML = `
          <div style="font-size:11px;font-weight:700;color:#17243A;">Run ICMP Ping / PDU</div>
          <div style="display:flex;gap:6px;">
            <select id="runner-src-dev" style="flex:1;padding:5px 6px;border:1px solid #DCE2EA;border-radius:4px;font-size:11px;background:#fff;"></select>
            <select id="runner-dst-dev" style="flex:1;padding:5px 6px;border:1px solid #DCE2EA;border-radius:4px;font-size:11px;background:#fff;"></select>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="btn-run-quick-pdu" class="btn btn-primary" style="flex:1;padding:6px 10px;font-size:11.5px;">▶ Run Ping</button>
            <button type="button" id="btn-run-starter-demo" class="btn btn-secondary" style="padding:6px 8px;font-size:11px;">Load Demo</button>
          </div>
        `;
        simViewPdu.prepend(box);

        document.getElementById("btn-run-quick-pdu").addEventListener("click", () => {
          this.runSelectedPair();
        });
        document.getElementById("btn-run-starter-demo").addEventListener("click", () => {
          NetSim.Workspace.loadStarterTopology();
          this.refreshDeviceSelectors();
        });
      }

      const stage = document.getElementById("canvas-stage");
      if (stage && !document.getElementById("floating-run-pill")) {
        const pill = document.createElement("button");
        pill.id = "floating-run-pill";
        pill.type = "button";
        pill.textContent = "▶ Run PDU";
        pill.style.cssText =
          "position:absolute;left:12px;bottom:12px;z-index:25;padding:7px 12px;border-radius:999px;border:1px solid #1E60AA;background:#2878D0;color:#fff;font-size:12px;font-weight:700;box-shadow:0 4px 12px rgba(23,36,58,0.18);";
        pill.addEventListener("click", () => {
          this.openRunnerModal();
        });
        stage.appendChild(pill);
      }
    },

    refreshDeviceSelectors() {
      const srcEl = document.getElementById("runner-src-dev");
      const dstEl = document.getElementById("runner-dst-dev");
      if (!srcEl || !dstEl) return;

      const devs = NetSim.State.devices;
      if (devs.length === 0) {
        const emptyOpt = `<option value="">-- Belum ada device --</option>`;
        srcEl.innerHTML = emptyOpt;
        dstEl.innerHTML = emptyOpt;
        return;
      }

      const opts = devs
        .map((d) => {
          const ip = NetSim.NetworkServices.getPrimaryIp(d);
          return `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}${ip ? ` (${escapeHtml(ip)})` : ""}</option>`;
        })
        .join("");
      srcEl.innerHTML = opts;
      dstEl.innerHTML = opts;
      if (devs.length > 1) {
        dstEl.selectedIndex = 1;
      }
    },

    runSelectedPair() {
      this.refreshDeviceSelectors();
      const srcEl = document.getElementById("runner-src-dev");
      const dstEl = document.getElementById("runner-dst-dev");
      if (!srcEl || !dstEl || !srcEl.value || !dstEl.value) {
        NetSim.Notify.show("Tambahkan minimal 2 perangkat atau klik Load Demo dulu.", "warning", 2200);
        return;
      }
      if (srcEl.value === dstEl.value) {
        NetSim.Notify.show("Pilih perangkat sumber dan tujuan yang berbeda.", "warning", 2000);
        return;
      }
      NetSim.Simulation.sendSimplePdu(srcEl.value, dstEl.value);
    },

    openRunnerModal() {
      this.refreshDeviceSelectors();
      const devs = NetSim.State.devices;
      if (devs.length < 2) {
        NetSim.Modal.open({
          title: "Jalankan Simulasi Paket (PDU)",
          bodyHTML: `<p style="color:#5C6C84;font-size:12.5px;">Belum ada minimal 2 perangkat di workspace. Muat contoh topologi dulu agar bisa langsung menjalankan Ping/PDU.</p>`,
          footerButtons: [
            { label: "Batal", variant: "btn-ghost", onClick: () => NetSim.Modal.close() },
            {
              label: "Load Demo Topologi",
              variant: "btn-primary",
              onClick: () => {
                NetSim.Workspace.loadStarterTopology();
                this.refreshDeviceSelectors();
                NetSim.Modal.close();
              }
            }
          ]
        });
        return;
      }

      const options = devs
        .map((d) => {
          const ip = NetSim.NetworkServices.getPrimaryIp(d);
          return `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}${ip ? ` (${escapeHtml(ip)})` : ""}</option>`;
        })
        .join("");

      NetSim.Modal.open({
        title: "Jalankan Simulasi Paket (PDU)",
        bodyHTML: `
          <div style="display:flex;flex-direction:column;gap:10px;">
            <div>
              <label style="display:block;font-weight:600;margin-bottom:4px;">Source Device</label>
              <select id="modal-pdu-src" style="width:100%;padding:8px;border:1px solid #DCE2EA;border-radius:5px;">${options}</select>
            </div>
            <div>
              <label style="display:block;font-weight:600;margin-bottom:4px;">Destination Device</label>
              <select id="modal-pdu-dst" style="width:100%;padding:8px;border:1px solid #DCE2EA;border-radius:5px;">${options}</select>
            </div>
          </div>
        `,
        footerButtons: [
          { label: "Batal", variant: "btn-ghost", onClick: () => NetSim.Modal.close() },
          {
            label: "▶ Run PDU",
            variant: "btn-primary",
            onClick: () => {
              const sId = document.getElementById("modal-pdu-src").value;
              const dId = document.getElementById("modal-pdu-dst").value;
              NetSim.Modal.close();
              if (sId === dId) {
                NetSim.Notify.show("Pilih perangkat tujuan yang berbeda.", "warning", 2000);
                return;
              }
              NetSim.Simulation.sendSimplePdu(sId, dId);
            }
          }
        ]
      });

      const dstSelect = document.getElementById("modal-pdu-dst");
      if (dstSelect && devs.length > 1) dstSelect.selectedIndex = 1;
    }
  };

  const prevBootstrap = bootstrapNetSim;
  bootstrapNetSim = function () {
    prevBootstrap();
    NetSim.QuickRunner.init();
    const origRenderAll = NetSim.Workspace.renderAll.bind(NetSim.Workspace);
    NetSim.Workspace.renderAll = function () {
      origRenderAll();
      NetSim.QuickRunner.refreshDeviceSelectors();
    };
  };

})(window);
