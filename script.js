"use strict";

const STORAGE_KEY = "evergreen-secret-santa-v1";

const elements = {
  participantForm: document.querySelector("#participant-form"),
  participantName: document.querySelector("#participant-name"),
  participantSearch: document.querySelector("#participant-search"),
  participantSearchSummary: document.querySelector("#participant-search-summary"),
  participantList: document.querySelector("#participant-list"),
  emptyList: document.querySelector("#empty-list"),
  noParticipantMatches: document.querySelector("#no-participant-matches"),
  participantCount: document.querySelector("#participant-count"),
  participantLabel: document.querySelector("#participant-label"),
  listHint: document.querySelector("#list-hint"),
  generateButton: document.querySelector("#generate-button"),
  generateNote: document.querySelector("#generate-note"),
  resetButton: document.querySelector("#reset-button"),
  resetDialog: document.querySelector("#reset-dialog"),
  confirmResetButton: document.querySelector("#confirm-reset-button"),
  revealSection: document.querySelector("#reveal-section"),
  revealSearch: document.querySelector("#reveal-search"),
  revealSearchHint: document.querySelector("#reveal-search-hint"),
  revealParticipant: document.querySelector("#reveal-participant"),
  revealButton: document.querySelector("#reveal-button"),
  revealResult: document.querySelector("#reveal-result"),
  resultName: document.querySelector("#result-name"),
  hideResultButton: document.querySelector("#hide-result-button"),
  statusMessage: document.querySelector("#status-message"),
  holidayCountdown: document.querySelector("#holiday-countdown"),
  snowfall: document.querySelector("#snowfall")
};

let state = { participants: [], assignments: null, revealedParticipants: [] };
let editingName = null;
const MAX_VISIBLE_PARTICIPANTS = 50;

function normalizeName(name) {
  return name.trim().replace(/\s+/g, " ");
}

function isDuplicateName(name, participants, exceptName = null) {
  const normalized = name.toLocaleLowerCase();
  return participants.some((participant) =>
    participant.toLocaleLowerCase() === normalized &&
    participant.toLocaleLowerCase() !== (exceptName || "").toLocaleLowerCase()
  );
}

function randomInteger(maxExclusive) {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1) {
    throw new Error("A positive range is required for the name draw.");
  }

  if (window.crypto && typeof window.crypto.getRandomValues === "function") {
    const range = 0x100000000;
    const limit = Math.floor(range / maxExclusive) * maxExclusive;
    const value = new Uint32Array(1);
    do {
      window.crypto.getRandomValues(value);
    } while (value[0] >= limit);
    return value[0] % maxExclusive;
  }

  return Math.floor(Math.random() * maxExclusive);
}

function shuffledCopy(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const otherIndex = randomInteger(index + 1);
    [shuffled[index], shuffled[otherIndex]] = [shuffled[otherIndex], shuffled[index]];
  }
  return shuffled;
}

// Shuffle until the permutation has no fixed points; every accepted draw is a valid derangement.
function createAssignments(participants) {
  if (!Array.isArray(participants) || participants.length < 2) {
    throw new Error("Add at least two participants before generating the draw.");
  }

  const names = participants.map(normalizeName);
  if (names.some((name) => !name) || new Set(names.map((name) => name.toLocaleLowerCase())).size !== names.length) {
    throw new Error("Participant names must be non-empty and unique.");
  }

  let recipients;
  do {
    recipients = shuffledCopy(names);
  } while (recipients.some((recipient, index) => recipient === names[index]));

  const assignments = Object.fromEntries(names.map((name, index) => [name, recipients[index]]));
  if (!isValidAssignments(names, assignments)) {
    throw new Error("The draw could not be validated. Please try again.");
  }
  return assignments;
}

function isValidAssignments(participants, assignments) {
  if (!assignments || typeof assignments !== "object" || Array.isArray(assignments)) return false;
  const names = participants.map(normalizeName);
  const keys = Object.keys(assignments);
  const recipients = Object.values(assignments);

  return names.length >= 2 &&
    keys.length === names.length &&
    names.every((name) => Object.hasOwn(assignments, name)) &&
    recipients.every((recipient) => names.includes(recipient)) &&
    new Set(recipients).size === names.length &&
    names.every((name) => assignments[name] !== name);
}

function loadSavedState() {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === null) return { participants: [], assignments: null, revealedParticipants: [] };

  const parsed = JSON.parse(saved);
  if (!parsed || !Array.isArray(parsed.participants)) {
    throw new Error("Saved exchange data has an unexpected format.");
  }

  const participants = parsed.participants.map((name) => {
    if (typeof name !== "string" || !normalizeName(name)) {
      throw new Error("Saved participant data contains an invalid name.");
    }
    return normalizeName(name);
  });
  if (new Set(participants.map((name) => name.toLocaleLowerCase())).size !== participants.length) {
    throw new Error("Saved participant data contains duplicate names.");
  }

  const assignments = parsed.assignments === null ? null : parsed.assignments;
  if (assignments !== null && !isValidAssignments(participants, assignments)) {
    throw new Error("Saved Secret Santa assignments could not be validated.");
  }
  const revealedParticipants = parsed.revealedParticipants === undefined ? [] : parsed.revealedParticipants;
  if (!Array.isArray(revealedParticipants) ||
      revealedParticipants.some((name) => typeof name !== "string" || !participants.includes(name)) ||
      new Set(revealedParticipants).size !== revealedParticipants.length ||
      (assignments === null && revealedParticipants.length > 0)) {
    throw new Error("Saved reveal progress could not be validated.");
  }
  return { participants, assignments, revealedParticipants };
}

function saveState(nextState) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
}

function commitState(nextState, message, type = "success") {
  saveState(nextState);
  state = nextState;
  editingName = null;
  hideResult();
  render();
  setStatus(message, type);
}

function setStatus(message, type = "") {
  elements.statusMessage.textContent = message;
  elements.statusMessage.className = `status-message${type ? ` is-${type}` : ""}`;
}

function handleError(error) {
  console.error(error);
  setStatus(error instanceof Error ? error.message : "Something went wrong. Please try again.", "error");
}

function makeIconButton(label, symbol, className, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `icon-button ${className}`;
  button.setAttribute("aria-label", label);
  button.textContent = symbol;
  button.addEventListener("click", handler);
  return button;
}

function renderParticipants() {
  elements.participantList.replaceChildren();
  const query = elements.participantSearch.value.trim().toLocaleLowerCase();
  const matchingNames = state.participants.filter((name) => name.toLocaleLowerCase().includes(query));
  const visibleNames = matchingNames.slice(0, MAX_VISIBLE_PARTICIPANTS);
  elements.participantSearch.closest(".participant-search").hidden = state.participants.length === 0;
  elements.emptyList.hidden = state.participants.length > 0;
  elements.noParticipantMatches.hidden = state.participants.length === 0 || matchingNames.length > 0;

  if (state.participants.length > 0) {
    elements.participantSearchSummary.textContent = matchingNames.length > MAX_VISIBLE_PARTICIPANTS
      ? `Showing the first ${MAX_VISIBLE_PARTICIPANTS} of ${matchingNames.length} matches. Type more letters to narrow the list.`
      : query
        ? `${matchingNames.length} ${matchingNames.length === 1 ? "match" : "matches"} found.`
        : `Showing all ${matchingNames.length} participants.`;
  } else {
    elements.participantSearchSummary.textContent = "";
  }

  for (const name of visibleNames) {
    const row = document.createElement("li");
    row.className = "participant-row";

    const avatar = document.createElement("span");
    avatar.className = "person-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = name.charAt(0).toLocaleUpperCase();
    row.append(avatar);

    if (editingName === name && !state.assignments) {
      const input = document.createElement("input");
      input.className = "edit-input";
      input.type = "text";
      input.maxLength = 60;
      input.value = name;
      input.setAttribute("aria-label", `Edit ${name}`);

      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.append(
        makeIconButton("Save name", "✓", "save-button", () => updateParticipant(name, input.value)),
        makeIconButton("Cancel editing", "×", "cancel-button", () => {
          editingName = null;
          renderParticipants();
        })
      );
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") updateParticipant(name, input.value);
        if (event.key === "Escape") {
          editingName = null;
          renderParticipants();
        }
      });
      row.append(input, actions);
    } else {
      const label = document.createElement("span");
      label.className = "person-name";
      label.textContent = name;
      row.append(label);

      if (!state.assignments) {
        const actions = document.createElement("div");
        actions.className = "row-actions";
        actions.append(
          makeIconButton(`Edit ${name}`, "✎", "edit-button", () => {
            editingName = name;
            renderParticipants();
            elements.participantList.querySelector(".edit-input")?.focus();
          }),
          makeIconButton(`Remove ${name}`, "×", "remove-button", () => removeParticipant(name))
        );
        row.append(actions);
      }
    }
    elements.participantList.append(row);
  }
}

function renderRevealOptions() {
  const selectedName = elements.revealParticipant.value;
  const remainingParticipants = state.participants.filter((name) => !state.revealedParticipants.includes(name));
  const query = elements.revealSearch.value.trim().toLocaleLowerCase();
  const matchingNames = query
    ? remainingParticipants.filter((name) => name.toLocaleLowerCase().includes(query))
    : [];
  const visibleNames = matchingNames.slice(0, MAX_VISIBLE_PARTICIPANTS);
  elements.revealParticipant.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = !remainingParticipants.length
    ? "Everyone has revealed"
    : !query
      ? "Type above to search…"
      : matchingNames.length
        ? "Choose your name…"
        : "No matching names";
  elements.revealParticipant.append(placeholder);

  for (const name of visibleNames) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    elements.revealParticipant.append(option);
  }
  elements.revealParticipant.value = visibleNames.includes(selectedName) ? selectedName : "";
  elements.revealParticipant.disabled = !visibleNames.length || !elements.revealResult.hidden;
  elements.revealButton.disabled = !elements.revealParticipant.value || !state.assignments || !elements.revealResult.hidden;
  elements.revealSearch.disabled = remainingParticipants.length === 0 || !elements.revealResult.hidden;
  elements.revealSearchHint.textContent = !remainingParticipants.length
    ? "Everyone has revealed their match."
    : !query
      ? `Search ${remainingParticipants.length.toLocaleString()} remaining participants by name.`
      : matchingNames.length > MAX_VISIBLE_PARTICIPANTS
        ? `Showing the first ${MAX_VISIBLE_PARTICIPANTS} of ${matchingNames.length} matches. Type more letters to narrow the results.`
        : matchingNames.length
          ? `${matchingNames.length} ${matchingNames.length === 1 ? "match" : "matches"} found.`
          : "No names match your search.";
  document.querySelector("#reveal-complete").hidden = remainingParticipants.length !== 0;
}

function render() {
  const count = state.participants.length;
  const locked = Boolean(state.assignments);
  elements.participantCount.textContent = String(count);
  elements.participantLabel.textContent = count === 1 ? "person" : "people";
  elements.participantName.disabled = locked;
  elements.participantForm.querySelector("button").disabled = locked;
  elements.resetButton.disabled = count === 0 && !locked;
  elements.generateButton.disabled = count < 2 || locked;
  elements.generateButton.innerHTML = locked
    ? '<span aria-hidden="true">✓</span> Secret Santa is ready'
    : '<span aria-hidden="true">✦</span> Generate Secret Santa <span aria-hidden="true">→</span>';
  elements.generateNote.textContent = locked
    ? "The draw is saved on this device. Reset the exchange to start over."
    : count < 2
      ? "Your list needs at least two people before the draw."
      : "Everyone gets one person, and no one gets themselves.";
  elements.listHint.innerHTML = locked
    ? '<span aria-hidden="true">🔒</span> Your list is locked until you reset the exchange.'
    : '<span aria-hidden="true">✦</span> Add at least 2 people to draw names.';

  renderParticipants();
  elements.revealSection.hidden = !locked;
  if (locked) renderRevealOptions();
}

function addParticipant(value) {
  const name = normalizeName(value);
  if (!name) {
    setStatus("Enter a name before adding a participant.", "error");
    return;
  }
  if (isDuplicateName(name, state.participants)) {
    setStatus(`${name} is already on the list. Names must be unique.`, "error");
    return;
  }
  commitState({ participants: [...state.participants, name], assignments: null, revealedParticipants: [] }, `${name} is on the list!`, "success");
  elements.participantName.value = "";
  elements.participantName.focus();
}

function updateParticipant(oldName, value) {
  const name = normalizeName(value);
  if (!name) {
    setStatus("A participant name cannot be empty.", "error");
    return;
  }
  if (isDuplicateName(name, state.participants, oldName)) {
    setStatus(`${name} is already on the list. Names must be unique.`, "error");
    return;
  }
  const participants = state.participants.map((participant) => participant === oldName ? name : participant);
  commitState({ participants, assignments: null, revealedParticipants: [] }, `${name}'s name has been updated.`, "success");
}

function removeParticipant(name) {
  const participants = state.participants.filter((participant) => participant !== name);
  commitState({ participants, assignments: null, revealedParticipants: [] }, `${name} was removed from the list.`, "success");
}

function hideResult() {
  elements.resultName.textContent = "";
  elements.revealResult.hidden = true;
  elements.revealResult.classList.remove("is-open");
}

function revealRecipientFor(name) {
  if (!state.assignments || !state.participants.includes(name) || state.revealedParticipants.includes(name)) {
    setStatus("Choose a participant from the list to reveal their match.", "error");
    return;
  }

  const nextState = {
    ...state,
    revealedParticipants: [...state.revealedParticipants, name]
  };
  saveState(nextState);
  state = nextState;
  elements.revealSearch.value = "";
  render();
  elements.resultName.textContent = `Your Christmas gift goes to ${state.assignments[name]}!`;
  elements.revealResult.hidden = false;
  elements.revealResult.classList.remove("is-open");
  void elements.revealResult.offsetWidth;
  elements.revealResult.classList.add("is-open");
  elements.revealParticipant.disabled = true;
  elements.revealButton.disabled = true;
  setStatus("A little holiday surprise, just for you!", "success");
}

function resetExchange() {
  commitState({ participants: [], assignments: null, revealedParticipants: [] }, "Your exchange has been reset. Start a fresh list whenever you’re ready.", "success");
  elements.revealParticipant.value = "";
  elements.participantName.value = "";
}

function updateCountdown() {
  const today = new Date();
  let christmas = new Date(today.getFullYear(), 11, 25);
  if (today > christmas) christmas = new Date(today.getFullYear() + 1, 11, 25);
  const days = Math.ceil((christmas - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
  elements.holidayCountdown.textContent = days === 0
    ? "Merry Christmas! The magic is here."
    : days === 1
      ? "Just 1 day until Christmas"
      : `${days} days until Christmas`;
}

function addSnowflakes() {
  const symbols = ["❄", "✧", "•"];
  for (let index = 0; index < 18; index += 1) {
    const flake = document.createElement("span");
    flake.className = "snowflake";
    flake.textContent = symbols[index % symbols.length];
    flake.style.left = `${(index * 47 + 13) % 100}%`;
    flake.style.animationDuration = `${14 + (index % 8) * 2}s`;
    flake.style.animationDelay = `${-((index * 3) % 20)}s`;
    flake.style.fontSize = `${8 + (index % 4) * 3}px`;
    elements.snowfall.append(flake);
  }
}

elements.participantForm.addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    addParticipant(elements.participantName.value);
  } catch (error) {
    handleError(error);
  }
});

elements.generateButton.addEventListener("click", () => {
  try {
    if (state.assignments) {
      setStatus("This draw is already saved. Reset the exchange if you want to start again.", "error");
      return;
    }
    const assignments = createAssignments(state.participants);
    commitState({ ...state, assignments }, "The names are drawn! Pass the device around for each private reveal.", "success");
    elements.revealSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (error) {
    handleError(error);
  }
});

elements.resetButton.addEventListener("click", () => {
  if (typeof elements.resetDialog.showModal === "function") {
    elements.resetDialog.showModal();
  } else if (window.confirm("Reset this Secret Santa exchange and clear its saved data?")) {
    try {
      resetExchange();
    } catch (error) {
      handleError(error);
    }
  }
});

elements.confirmResetButton.addEventListener("click", (event) => {
  event.preventDefault();
  try {
    resetExchange();
    elements.resetDialog.close();
  } catch (error) {
    handleError(error);
  }
});

elements.revealParticipant.addEventListener("change", () => {
  hideResult();
  elements.revealButton.disabled = !elements.revealParticipant.value || !state.assignments;
  setStatus("");
});

elements.participantSearch.addEventListener("input", renderParticipants);

elements.revealSearch.addEventListener("input", () => {
  renderRevealOptions();
  setStatus("");
});

elements.revealButton.addEventListener("click", () => {
  try {
    revealRecipientFor(elements.revealParticipant.value);
  } catch (error) {
    handleError(error);
  }
});

elements.hideResultButton.addEventListener("click", () => {
  hideResult();
  renderRevealOptions();
  setStatus("Your reveal is hidden. Pass the device along when you’re ready.");
});

try {
  state = loadSavedState();
} catch (error) {
  handleError(error);
}
render();
updateCountdown();
addSnowflakes();
setInterval(updateCountdown, 60 * 60 * 1000);
