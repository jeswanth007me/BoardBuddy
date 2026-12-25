
async function scaleImageFile(file, maxEdge = 800, quality = 0.75) {
  return new Promise((resolve) => {
    if (!file || !file.type || !file.type.startsWith("image/")) {
      resolve(file);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (Math.max(width, height) <= maxEdge) {
        resolve(file);
        return;
      }
      const scale = maxEdge / Math.max(width, height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) {
          resolve(file);
          return;
        }
        resolve(new File([blob], (file.name || "photo").replace(/\.[^/.]+$/, "") + ".jpg", { type: "image/jpeg" }));
      }, "image/jpeg", quality);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const csrfToken = document.querySelector('meta[name="csrf-token"]').content;

const fileInput = document.querySelector("#image-input");
const uploadZone = document.querySelector("#upload-zone");
const previewWrap = document.querySelector("#preview-wrap");
const previewImage = document.querySelector("#image-preview");
const fileName = document.querySelector("#file-name");
const analyzeButton = document.querySelector("#analyze-button");
const uploadMessage = document.querySelector("#upload-message");
const serviceStatus = document.querySelector("#service-status");
const serviceStatusText = document.querySelector("#service-status-text");

const inventoryCount = document.querySelector("#inventory-count");
const suggestionsList = document.querySelector("#suggestions-list");
const clearInventoryBtn = document.querySelector("#clear-inventory");
const projectsGrid = document.querySelector("#projects-grid");

const activeSection = document.querySelector("#active-project-section");
const planOptions = document.querySelector("#plan-options");
const planReview = document.querySelector("#plan-review");
const planStatus = document.querySelector("#plan-status");
const planError = document.querySelector("#plan-error");
const acceptPlan = document.querySelector("#accept-plan");
const cancelPlan = document.querySelector("#cancel-plan");
const leavePlan = document.querySelector("#leave-plan");

const activeTitle = document.querySelector("#active-project-title");
const activeSummary = document.querySelector("#active-project-summary");
const activeDifficulty = document.querySelector("#active-project-difficulty");
const activeOptional = document.querySelector("#active-project-optional");
const partsList = document.querySelector("#parts-list");
const safetyChecklist = document.querySelector("#safety-checklist");
const projectSteps = document.querySelector("#project-steps");
const progressLabel = document.querySelector("#step-progress-label");
const progressFill = document.querySelector("#progress-bar-fill");
const circuitGuideCard = document.querySelector("#circuit-guide-card");
const circuitGuideTitle = document.querySelector("#circuit-guide-title");
const circuitGuideSubtitle = document.querySelector("#circuit-guide-subtitle");
const circuitTemplateBadge = document.querySelector("#circuit-template-badge");
const circuitStatusBadge = document.querySelector("#circuit-status-badge");
const circuitPowerText = document.querySelector("#circuit-power-source-text");
const circuitCanvasContainer = document.querySelector("#circuit-canvas-container");
const circuitConnectionsTbody = document.querySelector("#circuit-connections-tbody");
const troubleshootingList = document.querySelector("#troubleshooting-list");

let selectedFile = null;
let previewUrl = null;
let inventory = [];
let projects = [];
let goal = {};
let activeProjectId = null;
let selectedPlan = null;
let completedSteps = new Set();
let checkedSafety = new Set();

function setMessage(message) {
  uploadMessage.textContent = message;
}

function setSelectedFile(file) {
  setMessage("");
  if (!file) return;
  if (!allowedTypes.has(file.type)) {
    setMessage("Choose a JPEG, PNG, or WebP image.");
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    setMessage("That image is over the 8 MiB limit. Choose a smaller photo.");
    return;
  }

  selectedFile = file;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  previewImage.src = previewUrl;
  fileName.textContent = file.name;
  uploadZone.hidden = true;
  previewWrap.hidden = false;
  analyzeButton.disabled = false;
}

function setServiceStatus(state, text) {
  serviceStatus.dataset.state = state;
  serviceStatusText.textContent = text;
}

async function checkService() {
  try {
    const response = await fetch("/api/health");
    const health = await response.json();
    if (health.provider === "offline") {
      setServiceStatus("offline", "Offline test · AI off");
    } else if (health.provider === "gemini") {
      setServiceStatus("offline", health.status === "manual" ? "Gemini · manual teacher photos only" : "Image inference disabled");
    } else if (health.ollama !== "online") {
      setServiceStatus("offline", "Ollama is not responding on the server");
    } else if (!health.model_available) {
      setServiceStatus("missing", `${health.model} is not installed`);
    } else {
      setServiceStatus("online", `Ollama · ${health.model} ready`);
    }
  } catch (_error) {
    setServiceStatus("offline", "Could not check image provider");
  }
}

function addText(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

// --- Shared Inventory API ---------------------------------------------------

async function loadInventory() {
  try {
    const response = await fetch("/api/inventory", { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    // Keep keyboard focus on the student's choice between unchanged polls.
    if (JSON.stringify(data.items) === JSON.stringify(inventory)) return;
    inventory = data.items || [];
    renderInventory();
    renderProjects();
    renderActiveProject();
  } catch (_err) {
    // transient network error; will retry on next poll
  }
}

async function updateInventoryItem(id, updates) {
  try {
    const response = await fetch(`/api/inventory/${id}`, {
      method: "PATCH",
      headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    });
    if (!response.ok) return;
    const data = await response.json();
    const idx = inventory.findIndex((item) => item.id === id);
    if (idx !== -1) {
      inventory[idx] = data.item;
    }
    renderInventory();
    renderProjects();
    renderActiveProject();
  } catch (_err) {
    setMessage("Could not update component on server.");
  }
}

async function deleteInventoryItem(id) {
  try {
    const response = await fetch(`/api/inventory/${id}`, {
      method: "DELETE",
      headers: { "X-CSRF-Token": csrfToken },
    });
    if (!response.ok) return;
    inventory = inventory.filter((item) => item.id !== id);
    renderInventory();
    renderProjects();
    renderActiveProject();
  } catch (_err) {
    setMessage("Could not delete component.");
  }
}

async function addManualPart() {
  try {
    const response = await fetch("/api/inventory", {
      method: "POST",
      headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "New component",
        evidence: "Added manually on workbench.",
        uncertainty: "Verify markings and pinout from datasheet.",
        confirmed: false,
        source: "manual",
      }),
    });
    if (!response.ok) return;
    const data = await response.json();
    inventory = data.items || [];
    renderInventory();
    renderProjects();
    renderActiveProject();
    const firstInput = suggestionsList.querySelector(".component-name");
    if (firstInput) firstInput.focus();
  } catch (_err) {
    setMessage("Could not add part.");
  }
}

async function clearAllInventory() {
  if (!confirm("Clear all items from your bench inventory?")) return;
  try {
    await fetch("/api/inventory/clear", {
      method: "POST",
      headers: { "X-CSRF-Token": csrfToken },
    });
    inventory = [];
    renderInventory();
    renderProjects();
    renderActiveProject();
  } catch (_err) {
    setMessage("Could not clear inventory.");
  }
}

function renderInventory() {
  inventoryCount.textContent = `(${inventory.length})`;
  suggestionsList.replaceChildren();
  if (inventory.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const mark = addText(empty, "span", "empty-mark", "📦");
    mark.setAttribute("aria-hidden", "true");
    addText(empty, "p", "", "No components in inventory yet.");
    addText(empty, "span", "", "Capture a photo here, or use the phone camera to send parts to this bench.");
    suggestionsList.append(empty);
    return;
  }

  inventory.forEach((part) => {
    const card = document.createElement("article");
    card.className = `component-card${part.confirmed ? " is-confirmed" : ""}`;

    const head = document.createElement("div");
    head.className = "component-head";

    const nameInput = document.createElement("input");
    nameInput.className = "component-name";
    nameInput.type = "text";
    nameInput.maxLength = 120;
    nameInput.value = part.name;
    nameInput.setAttribute("aria-label", "Component name; edit to correct");
    nameInput.addEventListener("change", () => {
      updateInventoryItem(part.id, { name: nameInput.value });
    });
    head.append(nameInput);

    if (part.source) {
      const srcBadge = addText(head, "span", "source-badge", part.source);
      srcBadge.title = `Identified via ${part.source}`;
    }

    const confirmLabel = document.createElement("label");
    confirmLabel.className = "confirm-label";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = part.confirmed;
    checkbox.setAttribute("aria-label", `Confirm ${part.name || "this part"}`);
    checkbox.addEventListener("change", () => {
      updateInventoryItem(part.id, { confirmed: checkbox.checked });
    });
    confirmLabel.append(checkbox, document.createTextNode("I confirm"));
    head.append(confirmLabel);

    const removeButton = document.createElement("button");
    removeButton.className = "remove-part";
    removeButton.type = "button";
    removeButton.textContent = "✕";
    removeButton.setAttribute("aria-label", `Remove ${part.name || "this part"}`);
    removeButton.addEventListener("click", () => deleteInventoryItem(part.id));
    head.append(removeButton);

    card.append(head);
    addText(card, "p", "component-detail", `Evidence: ${part.evidence || "None listed."}`);
    addText(card, "p", "component-detail", `Uncertainty: ${part.uncertainty || "Verify pinout."}`);
    suggestionsList.append(card);
  });
}

// --- Project Catalog & Recommendation Engine --------------------------------

function partMatch(requiredAliases, itemName) {
  // Whole words avoid matching LED in OLED or resistor in photoresistor.
  const normalize = text => " " + text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const text = normalize(itemName);
  return requiredAliases.some(alias => alias !== "diode" && text.includes(normalize(alias)));
}

function evaluateProject(project) {
  const confirmedItems = inventory.filter((item) => item.confirmed && item.name.trim());
  const allItems = inventory.filter((item) => item.name.trim());

  if (confirmedItems.length === 0) {
    const total = project.required_parts.length;
    return {
      readiness: "missing",
      badgeText: "No parts confirmed",
      confirmedCount: 0,
      total,
      partsStatus: project.required_parts.map((req) => {
        const hasUnconfirmed = allItems.some((item) => partMatch(req.aliases, item.name));
        return { ...req, status: hasUnconfirmed ? "uncertain" : "missing" };
      }),
    };
  }

  let confirmedCount = 0;
  const partsStatus = [];

  for (const req of project.required_parts) {
    const hasConfirmed = confirmedItems.some((item) => partMatch(req.aliases, item.name));
    const hasUnconfirmed = !hasConfirmed && allItems.some((item) => partMatch(req.aliases, item.name));

    let status = "missing";
    if (hasConfirmed) {
      status = "confirmed";
      confirmedCount += 1;
    } else if (hasUnconfirmed) {
      status = "uncertain";
    }

    partsStatus.push({ ...req, status });
  }

  const total = project.required_parts.length;
  let readiness = "missing";
  let badgeText = `Needs ${total - confirmedCount} parts`;

  if (confirmedCount === total) {
    readiness = "ready";
    badgeText = "All part names matched";
  } else if (confirmedCount >= Math.ceil(total / 2)) {
    readiness = "almost";
    badgeText = `Missing ${total - confirmedCount} part${total - confirmedCount === 1 ? "" : "s"}`;
  }

  return { readiness, badgeText, confirmedCount, total, partsStatus };
}

function updateGoal(data) {
  goal = data.intention || {};
  if (goal.label) document.querySelector("#goal-label").textContent = goal.label;
}

function applyPlan(data) {
  updateGoal(data);
  projects = data.projects;
  activeProjectId = data.active_project_id;
  selectedPlan = null;
  completedSteps.clear();
  checkedSafety.clear();
  document.querySelector("#reference-netlist").open = false;
  document.querySelector("#catalog").open = false;
  const catalog = document.querySelector("#catalog-list");
  catalog.replaceChildren();
  for (const project of projects) {
    const item = document.createElement("li");
    const button = addText(item, "button", "text-button", project.title);
    button.type = "button";
    button.addEventListener("click", () => reviewPlan(project));
    catalog.append(item);
  }
  renderProjects();
  renderActiveProject();
}

async function loadProjects() {
  if (acceptPlan.disabled) return;
  const previous = activeProjectId;
  try {
    const response = await fetch("/api/plan", { cache: "no-store" });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (acceptPlan.disabled || previous !== activeProjectId) return;
    planError.textContent = "";
    if (!projects.length || activeProjectId !== data.active_project_id) applyPlan(data);
    else if (data.intention && data.intention.label !== goal.label) {
      updateGoal(data);
      renderProjects();
    }
  } catch {
    planError.textContent = "Could not load experiments. Reload the page to try again.";
  }
}

function reviewPlan(project) {
  selectedPlan = project;
  planError.textContent = "";
  renderProjects();
  if (project) acceptPlan.focus();
  else document.querySelector("#catalog summary").focus();
}

async function savePlan(projectId) {
  acceptPlan.disabled = cancelPlan.disabled = leavePlan.disabled = true;
  planError.textContent = "";
  try {
    const response = await fetch("/api/plan", {
      method: "POST",
      headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
      body: JSON.stringify(projectId ? { project_id: projectId, accepted: true } : { project_id: null, leaving: activeProjectId }),
    });
    if (!response.ok) throw new Error();
    applyPlan(await response.json());
    if (activeProjectId) activeTitle.focus();
    else document.querySelector("#catalog summary").focus();
  } catch {
    planError.textContent = "Could not update your plan. Reload the page to check its status.";
  } finally {
    acceptPlan.disabled = cancelPlan.disabled = leavePlan.disabled = false;
  }
}

acceptPlan.addEventListener("click", () => {
  if (selectedPlan) savePlan(selectedPlan.id);
});
cancelPlan.addEventListener("click", () => reviewPlan(null));
leavePlan.addEventListener("click", () => {
  if (window.confirm("Leave the accepted experiment? Your step and safety check marks will reset. Your inventory will stay.")) {
    savePlan(null);
  }
});

function renderProjects() {
  planOptions.hidden = Boolean(activeProjectId || selectedPlan) || !projects.length;
  planReview.hidden = !selectedPlan;
  leavePlan.hidden = !activeProjectId;
  projectsGrid.replaceChildren();
  projectsGrid.hidden = true;
  if (activeProjectId) {
    planStatus.textContent = "Your accepted plan is below. Leaving it clears your step and safety check marks.";
    return;
  }
  if (selectedPlan) {
    planStatus.textContent = "Review your selection before opening the guide.";
    document.querySelector("#review-title").textContent = selectedPlan.title;
    document.querySelector("#review-summary").textContent = selectedPlan.summary;
    const parts = selectedPlan.required_parts.map(part => part.name + " × " + part.quantity);
    document.querySelector("#review-parts").textContent = "You’ll need " + parts.join(", ") + ".";
    return;
  }

  planStatus.textContent = "Confirm your components to see matching suggestions, or browse the catalog.";
  if (goal.mode === "cookbook") {
    planStatus.textContent = "Your lab instructions are saved. Guided cookbook planning is coming later. The catalog contains separate experiments.";
    return;
  }
  const byIdea = goal.mode === "idea";
  if (!byIdea && !inventory.some(item => item.confirmed && item.name.trim())) return;

  for (const proj of projects) {
    const evaluation = evaluateProject(proj);
    // A shared supply or cable alone tells us little about the student's goal.
    const relevant = evaluation.partsStatus.some(part =>
      part.status === "confirmed" && part.id !== "usb" && projects.every(other =>
        other === proj || !other.required_parts.some(req => req.id === part.id)));
    if (byIdea ? !goal.matches.includes(proj.id) : !relevant) continue;

    const card = document.createElement("article");
    card.className = "project-card";
    const header = document.createElement("div");
    header.className = "project-card-header";
    addText(header, "span", "project-card-diff", proj.difficulty);
    addText(header, "span", `readiness-tag readiness-${evaluation.readiness}`, evaluation.badgeText);
    card.append(header);
    addText(card, "h3", "project-card-title", proj.title);
    addText(card, "p", "project-card-summary", proj.summary);
    const button = addText(card, "button", "project-select-btn", "Review plan");
    button.type = "button";
    button.setAttribute("aria-label", `Review plan for ${proj.title}`);
    card.addEventListener("click", () => reviewPlan(proj));
    projectsGrid.append(card);
  }
  projectsGrid.hidden = !projectsGrid.childElementCount;
  if (byIdea) {
    planStatus.textContent = projectsGrid.hidden
      ? "No reviewed template matches those keywords. Edit your goal or browse the catalog."
      : "Possible matches by keyword. Check your equipment and requirements before accepting a template.";
    return;
  }
  planStatus.textContent = projectsGrid.hidden
    ? "No specific match yet. Confirm more parts or browse the catalog."
    : "These experiments match a confirmed part. Check the remaining equipment before you begin.";
}

function renderActiveProject() {
  const current = projects.find(p => p.id === activeProjectId);
  activeSection.hidden = !current;
  if (!current) {
    activeTitle.textContent = activeSummary.textContent = activeDifficulty.textContent = "";
    activeOptional.textContent = "";
    for (const panel of [partsList, projectSteps, safetyChecklist, circuitCanvasContainer,
                         circuitConnectionsTbody, troubleshootingList]) panel.replaceChildren();
    return;
  }

  activeTitle.textContent = current.title;
  activeSummary.textContent = current.summary;
  activeDifficulty.textContent = current.difficulty;

  if (current.optional_note) {
    activeOptional.textContent = `Note: ${current.optional_note}`;
    activeOptional.hidden = false;
  } else {
    activeOptional.hidden = true;
  }

  // 1. Render Checklist
  const evaluation = evaluateProject(current);
  partsList.replaceChildren();
  const labels = { confirmed: "Confirmed", uncertain: "Uncertain", missing: "Missing" };

  for (const part of evaluation.partsStatus) {
    const row = document.createElement("li");
    row.className = "part-row";

    const nameGroup = document.createElement("span");
    nameGroup.className = "part-name";
    nameGroup.append(document.createTextNode(part.name));
    addText(nameGroup, "span", "part-quantity", ` · ${part.quantity}`);

    const statusNode = addText(row, "span", `part-status status-${part.status}`, labels[part.status]);
    statusNode.setAttribute("aria-label", `${part.name}: ${labels[part.status]}`);
    row.prepend(nameGroup);
    partsList.append(row);
  }

  // 2. Render Safety Checks
  safetyChecklist.replaceChildren();
  (current.safety_checks || []).forEach((check, index) => {
    const item = document.createElement("li");
    item.className = "safety-item";

    const label = document.createElement("label");
    label.className = "safety-label";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = checkedSafety.has(index);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) checkedSafety.add(index);
      else checkedSafety.delete(index);
    });

    label.append(checkbox, document.createTextNode(check));
    item.append(label);
    safetyChecklist.append(item);
  });

  // 3. Render Steps with progress tracking
  projectSteps.replaceChildren();
  const steps = current.steps || [];
  progressLabel.textContent = `${completedSteps.size} of ${steps.length} completed`;
  const pct = steps.length ? Math.round((completedSteps.size / steps.length) * 100) : 0;
  progressFill.style.width = `${pct}%`;

  steps.forEach((stepText, index) => {
    const li = document.createElement("li");
    li.className = `step-item${completedSteps.has(index) ? " is-completed" : ""}`;

    const label = document.createElement("label");
    label.className = "step-label-wrap";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "step-checkbox";
    checkbox.checked = completedSteps.has(index);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) completedSteps.add(index);
      else completedSteps.delete(index);
      renderActiveProject();
    });

    const num = addText(label, "span", "step-num", `${index + 1}.`);
    const textNode = document.createElement("span");
    textNode.className = "step-text";
    textNode.textContent = stepText;

    label.prepend(checkbox);
    label.append(textNode);
    li.append(label);
    projectSteps.append(li);
  });

  // 4. Render 2D Circuit Guide & Netlist
  renderCircuitGuide(current, evaluation);
}

// --- Upload Photo & Analyze -------------------------------------------------



function renderCircuitGuide(current, evaluation) {
  if (!circuitGuideCard) return;

  const guide = current.circuit_guide;
  if (!guide) {
    if (circuitTemplateBadge) {
      circuitTemplateBadge.textContent = "Illustrative Template Only";
      circuitTemplateBadge.className = "circuit-template-badge is-illustrative";
    }
    if (circuitStatusBadge) {
      circuitStatusBadge.textContent = "No reference circuit";
      circuitStatusBadge.className = "circuit-status-badge status-missing";
    }
    if (circuitPowerText) {
      circuitPowerText.textContent = "No supported hardware circuit definition exists for this template. Do not invent pin mappings. Always disconnect power before wiring.";
    }
    if (circuitCanvasContainer) {
      circuitCanvasContainer.innerHTML = '<div class="diagram-empty-notice"><strong>Illustrative Template Only:</strong> No hardware reference circuit exists for this template. Do not invent pin mappings.</div>';
    }
    if (circuitConnectionsTbody) {
      circuitConnectionsTbody.innerHTML = '<tr><td colspan="6" class="circuit-empty-note">No reference wiring netlist for this template. Do not invent pin mappings.</td></tr>';
    }
    if (troubleshootingList) {
      troubleshootingList.innerHTML = '<li class="trouble-item"><span class="trouble-badge-item">Safety</span> <span class="trouble-text">Disconnect all power before placing or moving parts on the breadboard.</span></li>';
    }
    return;
  }

  // Populate reference headers
  if (circuitGuideTitle) circuitGuideTitle.textContent = `2D Circuit Guide: ${guide.label || current.title}`;
  if (circuitGuideSubtitle) circuitGuideSubtitle.textContent = guide.breadboard_layout_summary || "Component-to-pin wiring netlist with confirmed-parts check";

  if (circuitTemplateBadge) {
    circuitTemplateBadge.textContent = "Reference circuit";
    circuitTemplateBadge.className = "circuit-template-badge is-verified";
  }

  const partsMatched = evaluation.confirmedCount === evaluation.total && evaluation.total > 0;
  const missingCount = evaluation.total - evaluation.confirmedCount;

  if (circuitStatusBadge) {
    if (partsMatched) {
      circuitStatusBadge.textContent = "Part names matched · Check ratings and wiring with power off";
      circuitStatusBadge.className = "circuit-status-badge status-ready";
    } else {
      circuitStatusBadge.textContent = `Incomplete (${missingCount} part${missingCount === 1 ? "" : "s"} unconfirmed) — DO NOT POWER`;
      circuitStatusBadge.className = "circuit-status-badge status-missing";
    }
  }

  if (circuitPowerText) {
    circuitPowerText.textContent = `${guide.power_source}. Always keep USB unplugged while inserting or moving jumper wires. Never connect unknown voltages or power an unverified circuit.`;
  }

  // 1. Render Visual 2D Schematic Canvas
  if (circuitCanvasContainer) {
    circuitCanvasContainer.innerHTML = generateCircuitSvg(current.id, evaluation);
  }

  // 2. Render Connection Table Netlist
  if (circuitConnectionsTbody) {
    circuitConnectionsTbody.replaceChildren();
    const connections = guide.connections || [];

    connections.forEach((conn) => {
      const tr = document.createElement("tr");

      // Evaluate connection readiness based on all endpoint parts
      const partIds = conn.required_part_ids || (conn.required_part_id ? [conn.required_part_id] : []);
      const statuses = partIds.map((pid) => {
        const p = evaluation.partsStatus.find((req) => req.id === pid);
        return p ? p.status : "missing";
      });

      let partStatus = "confirmed";
      if (statuses.length === 0 || statuses.includes("missing")) {
        partStatus = "missing";
      } else if (statuses.includes("uncertain")) {
        partStatus = "uncertain";
      }

      // Net
      const tdNet = document.createElement("td");
      const netPill = document.createElement("span");
      netPill.className = "net-pill";
      netPill.textContent = conn.net;
      tdNet.append(netPill);

      // From Pin
      const tdFrom = document.createElement("td");
      tdFrom.className = "pin-cell";
      const fromStrong = document.createElement("strong");
      fromStrong.textContent = conn.from_component;
      const fromCode = document.createElement("code");
      fromCode.className = "pin-badge";
      fromCode.textContent = conn.from_pin;
      tdFrom.append(fromStrong, document.createTextNode(" "), fromCode);

      // To Pin
      const tdTo = document.createElement("td");
      tdTo.className = "pin-cell";
      const toStrong = document.createElement("strong");
      toStrong.textContent = conn.to_component;
      const toCode = document.createElement("code");
      toCode.className = "pin-badge";
      toCode.textContent = conn.to_pin;
      tdTo.append(toStrong, document.createTextNode(" "), toCode);

      // Wire Color Pill
      const tdWire = document.createElement("td");
      const wirePill = document.createElement("span");
      wirePill.className = "wire-pill";
      wirePill.style.borderColor = conn.wire_color;
      const wireDot = document.createElement("span");
      wireDot.className = "wire-dot";
      wireDot.style.background = conn.wire_color;
      wirePill.append(wireDot, document.createTextNode(` ${conn.wire_color_name}`));
      tdWire.append(wirePill);

      // Part Status
      const tdStatus = document.createElement("td");
      const statusPill = document.createElement("span");
      if (partStatus === "confirmed") {
        statusPill.className = "part-status status-confirmed";
        statusPill.textContent = "Parts matched";
      } else if (partStatus === "uncertain") {
        statusPill.className = "part-status status-uncertain";
        statusPill.textContent = "? Unconfirmed";
      } else {
        statusPill.className = "part-status status-missing";
        statusPill.textContent = "✗ Missing";
      }
      tdStatus.append(statusPill);

      // Notes
      const tdNotes = document.createElement("td");
      tdNotes.className = "conn-notes";
      tdNotes.textContent = conn.notes || "—";

      tr.append(tdNet, tdFrom, tdTo, tdWire, tdStatus, tdNotes);
      circuitConnectionsTbody.append(tr);
    });
  }

  // 3. Render Troubleshooting Checklist
  if (troubleshootingList) {
    troubleshootingList.replaceChildren();
    const items = guide.troubleshooting || [];
    items.forEach((itemText) => {
      const li = document.createElement("li");
      li.className = "trouble-item";

      const badge = document.createElement("span");
      badge.className = "trouble-badge-item";
      badge.textContent = "Check";

      const text = document.createElement("span");
      text.className = "trouble-text";
      text.textContent = itemText;

      li.append(badge, text);
      troubleshootingList.append(li);
    });
  }
}

async function analyzePhoto() {
  if (!selectedFile) return;
  analyzeButton.disabled = true;
  analyzeButton.textContent = imageWorkflow.cloud ? "Reviewing photo…" : "Analyzing with Ollama…";
  setMessage("");

  try {
    const fileToSend = await scaleImageFile(selectedFile, 800, 0.75);
    const response = await imageWorkflow.submit(fileToSend);
    if (!response) return setMessage("Review cancelled.");
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not analyze this photo.");
    const components = result.components || [];
    if (components.length === 0) {
      setMessage("No components clear enough to identify. Try a closer, brighter photo.");
      return;
    }
    // Automatically add to shared inventory as unconfirmed
    await fetch("/api/inventory", {
      method: "POST",
      headers: { "X-CSRF-Token": csrfToken, "Content-Type": "application/json" },
      body: JSON.stringify({ items: components, source: "photo upload" }),
    });
    await loadInventory();
    setMessage(`Added ${components.length} component${components.length === 1 ? "" : "s"} to your inventory review.`);
  } catch (error) {
    setMessage(error.message || "Could not submit this image.");
  } finally {
    analyzeButton.disabled = !selectedFile;
    analyzeButton.innerHTML = imageWorkflow.cloud ? "Review selected photo" : "<span aria-hidden=\"true\">🔍</span> Identify visible parts";
  }
}

// Event Listeners
fileInput.addEventListener("change", () => setSelectedFile(fileInput.files[0]));
analyzeButton.addEventListener("click", analyzePhoto);
document.querySelector("#change-photo").addEventListener("click", () => fileInput.click());
document.querySelector("#add-part").addEventListener("click", addManualPart);
clearInventoryBtn.addEventListener("click", clearAllInventory);

for (const eventName of ["dragenter", "dragover"]) {
  uploadZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    uploadZone.classList.add("is-dragging");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  uploadZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    uploadZone.classList.remove("is-dragging");
  });
}
uploadZone.addEventListener("drop", (event) => setSelectedFile(event.dataTransfer.files[0]));

// Initialize
checkService();
loadProjects().then(loadInventory);
window.addEventListener("focus", loadProjects);
window.addEventListener("pageshow", event => {
  if (event.persisted) loadProjects();
});

// Background poll for shared inventory sync (e.g. from phone captures)
setInterval(loadInventory, 4000);
