const POLL_MS = 100;
const DISCONNECTED_AFTER_SECONDS = 15;
const csrfMeta = document.querySelector('meta[name="csrf-token"]');
const csrfToken = csrfMeta ? csrfMeta.content : "";

// Core Relay DOM Elements (Required for Live Feed)
const image = document.querySelector("#relay-image");
const placeholder = document.querySelector("#monitor-placeholder");
const badge = document.querySelector("#monitor-badge");
const detail = document.querySelector("#monitor-detail");

// Optional Left Panel Elements (Snapshot & Inventory Pills)
const analyzeBtn = document.querySelector("#monitor-analyze-btn");
const actionStatus = document.querySelector("#monitor-action-status");
const autoAnalyzeToggle = document.querySelector("#auto-analyze-toggle");
const autoScanBadge = document.querySelector("#auto-scan-badge");
const quickInvCount = document.querySelector("#quick-inv-count");
const quickInvPills = document.querySelector("#quick-inv-pills");

// Optional Right Panel Elements (Project Guidance & Copilot Chat)
const planPanel = document.querySelector("#accepted-plan");
const planTitle = document.querySelector("#experiment-title");
const planPrompts = document.querySelector("#experiment-prompts");
const netlist = document.querySelector("#monitor-netlist");
const readinessBadge = document.querySelector("#assistant-readiness-badge");
const partsConfirmedText = document.querySelector("#context-parts-confirmed");
const partsMissingText = document.querySelector("#context-parts-missing");
const stepTitle = document.querySelector("#step-viewer-title");
const stepCounter = document.querySelector("#step-nav-counter");
const stepText = document.querySelector("#step-instruction-text");
const stepSafetyText = document.querySelector("#step-safety-text");
const prevStepBtn = document.querySelector("#prev-step-btn");
const nextStepBtn = document.querySelector("#next-step-btn");

const studioTools = document.querySelector("#studio-tools");
const diagram = document.querySelector("#studio-diagram");
const goalAction = document.querySelector("#goal-action");

const monitorCircuitTitle = document.querySelector("#monitor-circuit-title");
const monitorCircuitStatusTag = document.querySelector("#monitor-circuit-status-tag");
const monitorCircuitTbody = document.querySelector("#monitor-circuit-tbody");
const monitorTroubleList = document.querySelector("#monitor-trouble-list");

const chatFeed = document.querySelector("#chat-feed");
const chatForm = document.querySelector("#chat-form");
const chatInput = document.querySelector("#chat-input");
const chatSendBtn = document.querySelector("#chat-send-btn");

let shownSeq = 0;
let displayedFrame = null;
let objectUrl = null;
let pollFailures = 0;

const AUTO_ANALYZE_INTERVAL_MS = 6000; // Configurable cooldown between analyses
let autoAnalyzeEnabled = !imageWorkflow.cloud;
let autoAnalyzeInFlight = false;
let lastAnalyzedSeq = 0;
let lastAnalysisTime = 0;
let autoAnalyzeTimer = null;
let currentRelayState = "waiting";

let projects = [];
let inventory = [];
let activeProjectId = null;
let currentStepIndex = null;
let chatInFlight = false;
const CHAT_TIMEOUT_MS = 20000; // 20-second client-side timeout for chat

// --- Left Panel: Live Relay Logic ------------------------------------------

function setBadge(state, text) {
  if (badge) {
    badge.dataset.state = state;
    if (badge.textContent !== text) badge.textContent = text;
  }
}

function showImage(visible) {
  if (image) image.hidden = !visible;
  if (placeholder) placeholder.hidden = visible;
  if (analyzeBtn) analyzeBtn.disabled = !visible;
}

function clearImage() {
  if (image) image.removeAttribute("src");
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = null;
  shownSeq = 0;
  displayedFrame = null;
  showImage(false);
}

async function loadLatestFrame() {
  const response = await fetch("/api/relay/frame", { cache: "no-store" });
  if (response.status === 404) { clearImage(); throw new Error("Frame unavailable"); }
  if (!response.ok) throw new Error(`frame-http-${response.status}`);
  const seq = Number(response.headers.get("X-Relay-Seq")) || 0;
  const blob = await response.blob();
  const nextUrl = URL.createObjectURL(blob);
  const previousUrl = objectUrl;
  if (image) image.src = nextUrl;
  objectUrl = nextUrl;
  shownSeq = seq;
  displayedFrame = blob;
  showImage(true);
  if (previousUrl) URL.revokeObjectURL(previousUrl);
}

function renderRelayStatus(status) {
  currentRelayState = status.state;
  if (analyzeBtn) analyzeBtn.disabled = !shownSeq || status.state !== "live" || autoAnalyzeInFlight;
  const age = status.age_seconds;
  if (status.state === "stopped") {
    clearImage();
    setBadge("stopped", "CAMERA STOPPED");
    if (detail) detail.textContent = "The phone stopped its camera. The last frame was discarded.";
  } else if (status.state === "waiting") {
    if (shownSeq) clearImage();
    setBadge("waiting", "WAITING");
    if (detail) detail.textContent = "No frame has arrived yet. Start the camera on the phone.";
  } else if (age > DISCONNECTED_AFTER_SECONDS) {
    setBadge("disconnected", "PHONE DISCONNECTED?");
    if (detail) detail.textContent = `No new frame for ${Math.round(age)} s. The last frame is dimmed; phone may have lost connection.`;
  } else if (status.state === "stale") {
    setBadge("stale", "STALE");
    if (detail) detail.textContent = `No new frame for ${age.toFixed(1)} s. Showing the last frame received.`;
  } else {
    setBadge("live", "LIVE");
    const received = status.received_at ? new Date(status.received_at).toLocaleTimeString() : "";
    if (detail) detail.textContent = `Frame #${status.seq} · ${age.toFixed(1)} s old · received ${received}`;
  }
  if (image) image.classList.toggle("is-stale", status.state === "stale" || age > DISCONNECTED_AFTER_SECONDS);

  // Auto-scan lifecycle management
  if (status.state === "live") {
    if (autoAnalyzeEnabled && !autoAnalyzeInFlight) {
      maybeTriggerAutoAnalyze();
    }
  } else {
    if (!imageWorkflow.cloud && autoScanBadge && !autoAnalyzeInFlight) {
      autoScanBadge.textContent = `Auto-scan paused (${status.state})`;
      autoScanBadge.className = "auto-scan-badge is-paused";
    }
  }
}

async function pollRelay() {
  let delay = POLL_MS;
  try {
    const response = await fetch("/api/relay/status", { cache: "no-store" });
    if (response.status === 401) {
      currentRelayState = "disconnected";
      clearImage();
      setBadge("disconnected", "SIGNED OUT");
      window.dispatchEvent(new Event("boardbuddy-signout"));
      if (detail) detail.textContent = "Your session ended. Reload this page and sign in again.";
      return;
    }
    if (!response.ok) throw new Error(`status-http-${response.status}`);
    const status = await response.json();
    pollFailures = 0;
    if ((status.state === "live" || status.state === "stale") && status.seq !== shownSeq) {
      await loadLatestFrame();
    }
    renderRelayStatus(status);
  } catch (_error) {
    currentRelayState = "disconnected";
    if (analyzeBtn) analyzeBtn.disabled = true;
    pollFailures += 1;
    delay = Math.min(5000, POLL_MS * 2 ** Math.min(pollFailures, 4));
    setBadge("disconnected", "NO CONTACT");
    if (detail) detail.textContent = "Cannot reach the BoardBuddy server from this page. Retrying…";
    if (image) image.classList.add("is-stale");
  }
  window.setTimeout(pollRelay, delay);
}

// Start relay polling immediately if core elements are present
if (document.querySelector("#paired-image")) {
  // The offline phone link has its own direct channel and never starts auto-scan.
  autoAnalyzeEnabled = false;
} else if (image && placeholder && badge) {
  pollRelay();
} else {
  console.error("BoardBuddy: Core relay DOM elements (#relay-image, #monitor-placeholder, #monitor-badge) not found.");
}

// --- Left Panel: Controlled Automatic & Manual Frame Analysis -------------

async function performAnalysis(triggerSource = "manual") {
  if (imageWorkflow.cloud && triggerSource !== "manual") return;
  if (autoAnalyzeInFlight || chatInFlight) return;
  if (!shownSeq || currentRelayState !== "live") {
    if (actionStatus) actionStatus.textContent = "Wait for a live camera frame before scanning.";
    return;
  }

  autoAnalyzeInFlight = true;
  const targetSeq = shownSeq;
  lastAnalysisTime = Date.now();

  if (autoScanBadge) {
    autoScanBadge.textContent = imageWorkflow.cloud ? "Reviewing…" : "Analyzing…";
    autoScanBadge.className = "auto-scan-badge is-analyzing";
  }
  if (actionStatus) {
    actionStatus.textContent = imageWorkflow.cloud ? `Reviewing frame #${targetSeq}…` : `Analyzing frame #${targetSeq} with Ollama…`;
  }
  if (analyzeBtn) analyzeBtn.disabled = true;

  try {
    const analyzeRes = await imageWorkflow.submit(displayedFrame);
    if (!analyzeRes) {
      if (actionStatus) actionStatus.textContent = "Review cancelled.";
      if (autoScanBadge) autoScanBadge.textContent = "Manual review only";
      return;
    }
    const analyzeData = await analyzeRes.json();
    if (!analyzeRes.ok) throw new Error(analyzeData.error || "Analysis failed.");

    lastAnalyzedSeq = targetSeq;
    const components = analyzeData.components || [];
    const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

    if (components.length === 0) {
      if (actionStatus) {
        actionStatus.textContent = `No components identified in frame #${targetSeq} (${timeStr}). Reposition or frame closer.`;
      }
      if (autoScanBadge) {
        autoScanBadge.textContent = "No parts identified";
        autoScanBadge.className = "auto-scan-badge is-idle";
      }
    } else {
      const invRes = await fetch("/api/inventory", {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
        body: JSON.stringify({ items: components, source: "laptop monitor" }),
      });
      const invData = await invRes.json();
      await loadInventory();

      const createdCount = (invData.created || []).length;
      if (actionStatus) {
        if (createdCount > 0) {
          actionStatus.textContent = `Observed ${components.length} component(s) (${createdCount} new unconfirmed) at ${timeStr}.`;
        } else {
          actionStatus.textContent = `Observed ${components.length} known component(s) at ${timeStr}.`;
        }
      }
      if (autoScanBadge) {
        autoScanBadge.textContent = `Active (${components.length} parts)`;
        autoScanBadge.className = "auto-scan-badge is-active";
      }
    }
  } catch (err) {
    if (actionStatus) {
      actionStatus.textContent = `Analysis error: ${err.message}`;
    }
    if (autoScanBadge) {
      autoScanBadge.textContent = "Last scan failed";
      autoScanBadge.className = "auto-scan-badge is-error";
    }
  } finally {
    autoAnalyzeInFlight = false;
    if (analyzeBtn) analyzeBtn.disabled = !shownSeq || currentRelayState !== "live";
    // Schedule next automatic scan check after cooldown
    if (autoAnalyzeEnabled && currentRelayState === "live") {
      if (autoAnalyzeTimer) window.clearTimeout(autoAnalyzeTimer);
      autoAnalyzeTimer = window.setTimeout(maybeTriggerAutoAnalyze, AUTO_ANALYZE_INTERVAL_MS);
    }
  }
}

function maybeTriggerAutoAnalyze() {
  if (imageWorkflow.cloud || !autoAnalyzeEnabled) return;
  if (autoAnalyzeInFlight || chatInFlight) return;
  if (currentRelayState !== "live") return;
  if (!shownSeq || shownSeq === lastAnalyzedSeq) return;

  const now = Date.now();
  const elapsed = now - lastAnalysisTime;
  if (elapsed < AUTO_ANALYZE_INTERVAL_MS) {
    if (!autoAnalyzeTimer) {
      autoAnalyzeTimer = window.setTimeout(() => {
        autoAnalyzeTimer = null;
        maybeTriggerAutoAnalyze();
      }, AUTO_ANALYZE_INTERVAL_MS - elapsed + 100);
    }
    return;
  }

  performAnalysis("auto");
}

if (analyzeBtn) {
  analyzeBtn.addEventListener("click", () => {
    if (autoAnalyzeInFlight) {
      if (actionStatus) actionStatus.textContent = "Analysis already in progress, please wait…";
      return;
    }
    performAnalysis("manual");
  });
}

if (autoAnalyzeToggle && !imageWorkflow.cloud) {
  autoAnalyzeToggle.addEventListener("change", () => {
    autoAnalyzeEnabled = autoAnalyzeToggle.checked;
    if (autoAnalyzeEnabled) {
      if (autoScanBadge) {
        autoScanBadge.textContent = "Auto-scan ready";
        autoScanBadge.className = "auto-scan-badge is-idle";
      }
      if (actionStatus) actionStatus.textContent = "Automatic scanning resumed.";
      maybeTriggerAutoAnalyze();
    } else {
      if (autoAnalyzeTimer) window.clearTimeout(autoAnalyzeTimer);
      autoAnalyzeTimer = null;
      if (autoScanBadge) {
        autoScanBadge.textContent = "Auto-scan paused";
        autoScanBadge.className = "auto-scan-badge is-paused";
      }
      if (actionStatus) actionStatus.textContent = "Automatic scanning paused by user.";
    }
  });
}
// --- Shared Inventory & Projects Synchronization ---------------------------

function partMatch(requiredAliases, itemName) {
  // Whole words avoid matching LED in OLED or resistor in photoresistor.
  const normalize = text => " " + text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const text = normalize(itemName);
  return requiredAliases.some(alias => alias !== "diode" && text.includes(normalize(alias)));
}

let planRequest = 0;
let planVersion = 0;
const kitCheck = document.querySelector("#kit-check");
const kitResult = document.querySelector("#kit-result");
const identifyPart = document.querySelector("#identify-part");
const partResult = document.querySelector("#part-result");
const reviewStep = document.querySelector("#review-step-btn");
let queue = [], pos = 0;

// Relay LiveTutorView.KitCheck (Apache-2.0). Freeze the existing JPEG, do
// not recapture or schedule another scan. Observations never confirm inventory.
async function checkPhoto(identify) {
  const button = identify ? identifyPart : kitCheck;
  const output = identify ? partResult : kitResult;
  if (!button || !output || imageWorkflow.cloud || (!identify && !activeProjectId) || button.disabled) return;
  if (!displayedFrame || currentRelayState !== "live") {
    output.textContent = "Turn the camera on and point it at your parts, then run the check.";
    return;
  }
  if (autoAnalyzeInFlight || chatInFlight) {
    output.textContent = "Wait for the current scan or answer to finish.";
    return;
  }
  const version = planVersion, project = activeProjectId, frame = displayedFrame;
  button.disabled = true;
  output.textContent = "Checking the selected frame…";
  lastAnalysisTime = Date.now();
  autoAnalyzeInFlight = true;
  try {
    const response = await imageWorkflow.submit(frame, { identify, project });
    const result = await response.json();
    if (version !== planVersion) return;
    if (!response.ok) throw Error();
    if (identify) {
      const part = result.part;
      output.textContent = [
        "Possible match · " + part.name + (part.value ? " (" + part.value + ")" : "") + ".",
        part.purpose, part.tip, "Confirm the markings before use.",
      ].filter(Boolean).join(" ");
      return;
    }
    if (result.project_id !== project) throw Error();
    const parts = result.kit.parts;
    const presentCount = parts.filter(p => p.status === "present").length;
    const unseen = parts.filter(p => p.status === "missing").map(p => p.name);
    const unsure = parts.filter(p => p.status === "unsure").map(p => p.name);
    output.textContent = [
      "Photo estimate · " + presentCount + " of " + parts.length + " part types visible.",
      unseen.length ? "Not visible here · " + unseen.join(", ") + "." : "",
      unsure.length ? "Check more closely · " + unsure.join(", ") + "." : "",
      "Confirm parts, ratings and quantities yourself. Wiring and safety are unverified.",
    ].filter(Boolean).join(" ");
  } catch {
    if (version === planVersion) output.textContent = "Couldn’t check this frame. Check the plan and try again.";
  } finally {
    autoAnalyzeInFlight = false;
    button.disabled = false;
  }
}
kitCheck?.addEventListener("click", () => checkPhoto(false));
identifyPart?.addEventListener("click", () => checkPhoto(true));

async function loadProjects() {
  const request = ++planRequest;
  let data;
  try {
    const res = await fetch("/api/plan", { cache: "no-store" });
    if (res.ok) data = await res.json();
  } catch {
    // Leave inventory, camera and general questions usable without a plan.
  }
  if (request !== planRequest) return;
  if (data?.intention) {
    document.querySelector("#goal-label").textContent = data.intention.label;
    if (goalAction) {
      const { mode } = data.intention;
      goalAction.hidden = !mode;
      if (mode === "cookbook") {
        goalAction.href = "/welcome#cookbook";
        goalAction.textContent = "View saved instructions";
      } else if (mode === "idea") {
        goalAction.href = "/dashboard#project-recommendations";
        goalAction.textContent = "Review experiments";
      } else {
        goalAction.href = "/dashboard#components";
        goalAction.textContent = "Upload or confirm parts";
      }
    }
  }
  projects = data?.projects || [];
  const accepted = projects.find(p => p.id === data.active_project_id && p.steps?.length);
  const nextId = accepted?.id || null;
  if (activeProjectId !== nextId) {
    planVersion++;
    if (chatFeed) chatFeed.querySelectorAll(".chat-msg").forEach(msg => msg.remove());
    activeProjectId = nextId;
    queue = accepted ? accepted.steps.map((_, i) => i) : [];
    pos = 0;
    currentStepIndex = accepted ? 1 : null;
    if (kitResult) kitResult.textContent = "";
    if (partResult) partResult.textContent = "";
    if (netlist) netlist.open = false;
    studioTools?.querySelectorAll("details").forEach(panel => panel.open = false);
  }
  renderAssistantContext();
}

async function loadInventory() {
  if (!quickInvPills && !planPanel && !stepText) return;
  try {
    const res = await fetch("/api/inventory", { cache: "no-store" });
    if (!res.ok) throw new Error("Inventory unavailable");
    const data = await res.json();
    inventory = data.items || [];
    renderQuickInventory();
    renderAssistantContext();
  } catch {
    inventory = [];
    if (quickInvCount) quickInvCount.textContent = "(unavailable)";
    if (quickInvPills) quickInvPills.textContent = "Could not refresh components. Retrying…";
    renderAssistantContext();
  }
}

function renderQuickInventory() {
  if (!quickInvCount || !quickInvPills) return;
  const confirmed = inventory.filter((i) => i.confirmed);
  const unconfirmed = inventory.filter((i) => !i.confirmed);
  quickInvCount.textContent = `(${confirmed.length} confirmed · ${unconfirmed.length} unconfirmed)`;

  quickInvPills.replaceChildren();
  if (inventory.length === 0) {
    const hint = document.createElement("span");
    hint.className = "empty-hint";
    hint.textContent = "No parts in inventory yet. Capture a frame or confirm items on the workbench.";
    quickInvPills.append(hint);
    return;
  }

  inventory.forEach((item) => {
    const pill = document.createElement("span");
    pill.className = `inv-pill${item.confirmed ? " is-confirmed" : " is-unconfirmed"}`;
    pill.textContent = `${item.confirmed ? "✓ " : "? "}${item.name}`;
    pill.title = `${item.name} (${item.confirmed ? "Confirmed" : "Unconfirmed AI suggestion"})
Evidence: ${item.evidence || "N/A"}`;
    quickInvPills.append(pill);
  });
}

function renderAssistantContext() {
  const project = projects.find(p => p.id === activeProjectId);
  if (studioTools) studioTools.hidden = !project;
  if (planPanel) planPanel.hidden = !project;
  if (planPrompts) planPrompts.hidden = !project;
  if (planTitle) planTitle.textContent = project?.title || "";
  if (!project) {
    if (diagram) delete diagram.dataset.rendered;
    for (const node of [stepTitle, stepText, stepSafetyText, stepCounter, diagram, monitorCircuitTbody, monitorTroubleList]) {
      if (node) node.textContent = "";
    }
    return;
  }

  const confirmedItems = inventory.filter((i) => i.confirmed && i.name.trim());
  const allItems = inventory.filter((i) => i.name.trim());

  let confirmedCount = 0;
  const missingParts = [];
  const partsStatus = [];

  for (const req of (project.required_parts || [])) {
    const isConfirmed = confirmedItems.some((i) => partMatch(req.aliases, i.name));
    const isUnconfirmed = !isConfirmed && allItems.some((i) => partMatch(req.aliases, i.name));
    let status = "missing";
    if (isConfirmed) {
      status = "confirmed";
      confirmedCount += 1;
    } else if (isUnconfirmed) {
      status = "uncertain";
      missingParts.push(`${req.name} (? unconfirmed)`);
    } else {
      missingParts.push(req.name);
    }
    partsStatus.push({ ...req, status });
  }

  const total = (project.required_parts || []).length;
  if (confirmedItems.length === 0) {
    if (partsConfirmedText) partsConfirmedText.textContent = `Confirmed: 0 / ${total} (No parts confirmed yet)`;
    if (partsMissingText) partsMissingText.textContent = `All ${total} template parts unconfirmed: ${(project.required_parts || []).map(r => r.name).join(", ")}`;
    if (readinessBadge) {
      readinessBadge.className = "readiness-tag readiness-missing";
      readinessBadge.textContent = "No confirmed parts";
    }
  } else {
    if (partsConfirmedText) partsConfirmedText.textContent = `Confirmed: ${confirmedCount} / ${total}`;
    if (partsMissingText) partsMissingText.textContent = missingParts.length ? `Missing: ${missingParts.join(", ")}` : "All listed parts matched";

    if (readinessBadge) {
      if (confirmedCount === total && total > 0) {
        readinessBadge.className = "readiness-tag readiness-ready";
        readinessBadge.textContent = "Inventory matched";
      } else if (confirmedCount >= Math.ceil(total / 2)) {
        readinessBadge.className = "readiness-tag readiness-almost";
        readinessBadge.textContent = `Missing ${total - confirmedCount} part${total - confirmedCount === 1 ? "" : "s"}`;
      } else {
        readinessBadge.className = "readiness-tag readiness-missing";
        readinessBadge.textContent = `Needs ${total - confirmedCount} parts`;
      }
    }
  }

  const steps = project.steps || [];
  if (currentStepIndex > steps.length) currentStepIndex = steps.length || 1;
  if (currentStepIndex < 1) currentStepIndex = 1;

  if (stepTitle) stepTitle.textContent = `Step ${currentStepIndex} of ${steps.length}`;
  if (stepCounter) stepCounter.textContent = `${currentStepIndex} / ${steps.length}`;
  if (stepText) stepText.textContent = steps[currentStepIndex - 1] || "No instruction available.";

  const safetyRules = project.safety_checks || [];
  const safetyNote = safetyRules[(currentStepIndex - 1) % safetyRules.length] || "Disconnect all power before wiring.";
  if (stepSafetyText) stepSafetyText.textContent = safetyNote;

  if (prevStepBtn) prevStepBtn.disabled = pos === 0;
  if (nextStepBtn) {
    nextStepBtn.disabled = pos + 1 >= queue.length;
    nextStepBtn.textContent = !nextStepBtn.disabled && pos + 1 >= steps.length
      ? "Review step " + (queue[pos + 1] + 1) : "Next →";
  }
  if (reviewStep) {
    reviewStep.hidden = pos >= steps.length - 1;
    const queued = queue.slice(steps.length).includes(queue[pos]);
    reviewStep.setAttribute("aria-pressed", String(queued));
    reviewStep.textContent = queued ? "Remove from review" : "Review later";
  }

  // Render Circuit & Pinout Netlist
  renderMonitorCircuit(project, partsStatus, confirmedCount, total);
}

function renderMonitorCircuit(project, partsStatus, confirmedCount, total) {
  if (!monitorCircuitTbody) return;

  const guide = project.circuit_guide;
  if (diagram) {
    const key = [project.id, confirmedCount, total].join("-");
    if (diagram.dataset.rendered !== key) {
      diagram.innerHTML = guide ? generateCircuitSvg(project.id, { confirmedCount, total }) : "";
      diagram.dataset.rendered = key;
    }
  }
  if (!guide) {
    if (monitorCircuitTitle) monitorCircuitTitle.textContent = "Illustrative Template";
    if (monitorCircuitStatusTag) {
      monitorCircuitStatusTag.className = "circuit-status-tag tag-incomplete";
      monitorCircuitStatusTag.textContent = "Illustrative Template Only";
    }
    monitorCircuitTbody.innerHTML = '<tr><td colspan="5" class="circuit-empty-note"><strong>Illustrative Template</strong> — No reference circuit is available. Do not invent pin mappings.</td></tr>';
    if (monitorTroubleList) {
      monitorTroubleList.innerHTML = '<li class="trouble-item">Disconnect all power before placing or moving parts on the breadboard.</li>';
    }
    return;
  }

  if (monitorCircuitTitle) monitorCircuitTitle.textContent = guide.label || "Circuit & Pinout Netlist";

  const isBuildable = confirmedCount === total && total > 0;
  const missingCount = total - confirmedCount;

  if (monitorCircuitStatusTag) {
    if (isBuildable) {
      monitorCircuitStatusTag.className = "circuit-status-tag tag-ready";
      monitorCircuitStatusTag.textContent = "Inventory matched · disconnect power before wiring";
    } else {
      monitorCircuitStatusTag.className = "circuit-status-tag tag-incomplete";
      monitorCircuitStatusTag.textContent = `Incomplete (${missingCount} unconfirmed) — DO NOT POWER`;
    }
  }

  // Populate connection rows
  monitorCircuitTbody.replaceChildren();
  const connections = guide.connections || [];

  connections.forEach((conn) => {
    const tr = document.createElement("tr");

    // Evaluate connection readiness based on all endpoint parts
    const partIds = conn.required_part_ids || (conn.required_part_id ? [conn.required_part_id] : []);
    const statuses = partIds.map((pid) => {
      const p = partsStatus.find((req) => req.id === pid);
      return p ? p.status : "missing";
    });

    let connStatus = "confirmed";
    if (statuses.length === 0 || statuses.includes("missing")) {
      connStatus = "missing";
    } else if (statuses.includes("uncertain")) {
      connStatus = "uncertain";
    }

    // Net
    const tdNet = document.createElement("td");
    const netPill = document.createElement("span");
    netPill.className = "net-pill";
    netPill.textContent = conn.net;
    tdNet.append(netPill);

    // From
    const tdFrom = document.createElement("td");
    tdFrom.className = "pin-cell";
    const fromComp = document.createElement("strong");
    fromComp.textContent = conn.from_component;
    const fromPin = document.createElement("code");
    fromPin.className = "pin-code";
    fromPin.textContent = conn.from_pin;
    tdFrom.append(fromComp, document.createTextNode(" "), fromPin);

    // To
    const tdTo = document.createElement("td");
    tdTo.className = "pin-cell";
    const toComp = document.createElement("strong");
    toComp.textContent = conn.to_component;
    const toPin = document.createElement("code");
    toPin.className = "pin-code";
    toPin.textContent = conn.to_pin;
    tdTo.append(toComp, document.createTextNode(" "), toPin);

    // Wire
    const tdWire = document.createElement("td");
    const wirePill = document.createElement("span");
    wirePill.className = "wire-pill";
    wirePill.style.borderColor = conn.wire_color;
    const wireDot = document.createElement("span");
    wireDot.className = "wire-dot";
    wireDot.style.background = conn.wire_color;
    wirePill.append(wireDot, document.createTextNode(` ${conn.wire_color_name}`));
    tdWire.append(wirePill);

    // Status
    const tdStatus = document.createElement("td");
    const statusPill = document.createElement("span");
    if (connStatus === "confirmed") {
      statusPill.className = "status-pill is-confirmed";
      statusPill.textContent = "Parts matched";
    } else if (connStatus === "uncertain") {
      statusPill.className = "status-pill is-uncertain";
      statusPill.textContent = "? Unconfirmed";
    } else {
      statusPill.className = "status-pill is-missing";
      statusPill.textContent = "✗ Missing";
    }
    tdStatus.append(statusPill);

    tr.append(tdNet, tdFrom, tdTo, tdWire, tdStatus);
    monitorCircuitTbody.append(tr);
  });

  // Populate troubleshooting
  if (monitorTroubleList) {
    monitorTroubleList.replaceChildren();
    (guide.troubleshooting || []).forEach((tText, idx) => {
      const li = document.createElement("li");
      li.className = "trouble-item";
      const num = document.createElement("strong");
      num.textContent = `${idx + 1}. `;
      li.append(num, document.createTextNode(tText));
      monitorTroubleList.append(li);
    });
  }
}

// --- Right Panel: Lab Assistant Chat Logic ----------------------------------

function appendChatMessage(sender, text, isError = false) {
  if (!chatFeed) return;
  const msg = document.createElement("div");
  msg.className = `chat-msg ${sender}${isError ? " is-error" : ""}`;

  const bubble = document.createElement("div");
  bubble.className = "chat-bubble";

  const header = document.createElement("div");
  header.className = "bubble-header";
  const name = document.createElement("strong");
  name.textContent = sender === "user" ? "You" : "BoardBuddy";
  const time = document.createElement("span");
  time.className = "bubble-time";
  time.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  header.append(name, time);
  bubble.append(header);

  const lines = text.split("\n");
  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const p = document.createElement("p");
    p.textContent = trimmed;
    bubble.append(p);
  });

  msg.append(bubble);
  chatFeed.append(msg);
  chatFeed.scrollTop = chatFeed.scrollHeight;
}

async function sendChatMessage(message) {
  const text = (message || "").trim();
  if (!text) return;
  if (chatInFlight) return; // Prevent overlapping chat submissions

  const version = planVersion;
  const step = currentStepIndex;
  chatInFlight = true;
  appendChatMessage("user", text);
  if (chatInput) chatInput.value = "";
  if (chatSendBtn) chatSendBtn.disabled = true;

  // Pause auto-scan during active chat session so CPU is 100% dedicated to answering
  if (autoAnalyzeTimer) {
    window.clearTimeout(autoAnalyzeTimer);
    autoAnalyzeTimer = null;
  }
  if (!imageWorkflow.cloud && autoScanBadge && !autoAnalyzeInFlight) {
    autoScanBadge.textContent = "Paused for chat";
    autoScanBadge.className = "auto-scan-badge is-paused";
  }

  const thinkingMsg = document.createElement("div");
  thinkingMsg.className = "chat-msg assistant is-thinking";
  thinkingMsg.innerHTML = '<div class="chat-bubble"><p><em>BoardBuddy is considering your question…</em></p></div>';
  if (chatFeed) {
    chatFeed.append(thinkingMsg);
    chatFeed.scrollTop = chatFeed.scrollHeight;
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        message: text,
        project_id: activeProjectId,
        current_step: currentStepIndex,
      }),
    });
    const data = await response.json();
    if (version !== planVersion) return;
    if (step !== currentStepIndex) {
      appendChatMessage("assistant", "The step changed. Ask again about your current step.");
      return;
    }
    if (!response.ok) {
      appendChatMessage("assistant", `⚠️ ${data.error || "Could not get an answer from the local model."}`, true);
    } else {
      appendChatMessage("assistant", data.reply || "No reply generated.");
    }
  } catch (err) {
    if (version !== planVersion) return;
    if (err.name === "AbortError") {
      appendChatMessage("assistant", "⚠️ Request timed out after 20s. Try asking a shorter question or retry.", true);
    } else {
      appendChatMessage("assistant", `⚠️ Connection error: ${err.message}. Check that Ollama is running.`, true);
    }
  } finally {
    window.clearTimeout(timeoutId);
    thinkingMsg.remove();
    chatInFlight = false;
    if (chatSendBtn) chatSendBtn.disabled = false;
    if (chatInput) chatInput.focus();

    // Safely resume auto-scan after chat finishes
    if (autoAnalyzeEnabled && currentRelayState === "live" && !autoAnalyzeInFlight) {
      if (autoScanBadge) {
        autoScanBadge.textContent = "Auto-scan ready";
        autoScanBadge.className = "auto-scan-badge is-idle";
      }
      if (autoAnalyzeTimer) window.clearTimeout(autoAnalyzeTimer);
      autoAnalyzeTimer = window.setTimeout(maybeTriggerAutoAnalyze, 2000); // 2s pause before resuming
    }
  }
}

// --- Initialize Assistant Panel (Guarded) -----------------------------------

function initAssistantPanel() {
  if (!planPanel && !chatFeed && !quickInvPills) {
    return; // Assistant panel elements not present; skip safely
  }

  // Build Guide Tab Switcher
  // The dashboard owns selection and explicit acceptance, including in a separate tab.
  window.addEventListener("focus", loadProjects);
  window.addEventListener("pageshow", event => {
    if (event.persisted) loadProjects();
  });

  if (prevStepBtn) {
    prevStepBtn.addEventListener("click", () => {
      if (pos > 0) {
        currentStepIndex = queue[--pos] + 1;
        renderAssistantContext();
      }
    });
  }

  // Relay LessonRunner.handleContinue (Apache-2.0), student-selected
  // requeue only. Viewing a step never marks physical work complete.
  reviewStep?.addEventListener("click", () => {
    const project = projects.find(p => p.id === activeProjectId);
    if (!project || pos >= project.steps.length - 1) return;
    const idx = queue[pos];
    const queued = queue.indexOf(idx, project.steps.length);
    if (queued < 0) queue = [...queue, idx];
    else queue.splice(queued, 1);
    renderAssistantContext();
  });

  if (nextStepBtn) {
    nextStepBtn.addEventListener("click", () => {
      const project = projects.find((p) => p.id === activeProjectId);
      if (project && pos + 1 < queue.length) {
        currentStepIndex = queue[++pos] + 1;
        renderAssistantContext();
      }
    });
  }

  if (chatForm) {
    chatForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (chatInput) sendChatMessage(chatInput.value);
    });
  }

  document.querySelectorAll(".prompt-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const prompt = chip.getAttribute("data-prompt");
      if (prompt) sendChatMessage(prompt);
    });
  });

  loadProjects().then(loadInventory);
  setInterval(loadInventory, 4000);
}

initAssistantPanel();
