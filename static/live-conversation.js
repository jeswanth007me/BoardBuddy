// Private, per-page caption state. The clipboard is written only on a user click.
class LiveConversation {
  feed = document.querySelector("#chat-feed");
  copy = document.querySelector("#copy-conversation");
  status = document.querySelector("#conversation-status");
  messages = [];
  pending = {};
  interrupted = false;

  constructor() {
    this.copy.addEventListener("click", async () => {
      const text = this.messages.map(({ role, body, state }) => {
        const speaker = role === "user" ? "You" : "BoardBuddy";
        const label = state.textContent ? " [" + state.textContent + "]" : "";
        return speaker + label + ": " + body.textContent.trim();
      }).join("\n\n");
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        this.status.textContent = "Conversation copied";
      } catch {
        this.status.textContent = "Clipboard unavailable. Select and copy the text above.";
      }
    });
  }

  clear() {
    this.feed.replaceChildren();
    this.messages = [];
    this.pending = {};
    this.interrupted = false;
    this.copy.disabled = true;
    this.status.textContent = "Waiting for speech";
  }

  // A question can arrive after its answer starts. Keep separate speaker
  // buffers and place late input before that turn's response.
  create(role) {
    const { msg, bubble, header } = teacherBubble(role);
    const body = document.createElement("p");
    const state = document.createElement("span");
    state.textContent = "Partial";
    header.append(state);
    bubble.append(body);
    const item = { role, msg, body, state, text: "" };
    const answer = role === "user" && !this.pending.next && this.pending.assistant;
    if (answer) {
      this.feed.insertBefore(msg, answer.msg);
      this.messages.splice(this.messages.indexOf(answer), 0, item);
    } else {
      this.feed.append(msg);
      this.messages.push(item);
    }
    this.pending[role] = item;
    this.copy.disabled = false;
    return item;
  }

  update(role, part, interim = false) {
    if (!part) return;
    if (part.finished === true && !part.text && this.pending[role]) {
      this.pending[role].done = true;
      this.pending[role].state.textContent = "";
      return;
    }
    if (typeof part.text !== "string") return;
    const text = part.text;
    if (!text.trim() && !this.pending[role]) return;
    const previous = this.pending[role];
    if (role === "user" && previous?.done && this.pending.assistant && text !== previous.text) {
      // A new utterance can precede the interruption notification.
      this.pending.next = true;
      delete this.pending.user;
    }
    const item = this.pending[role] || this.create(role);
    if (item.done) return;
    // Interim recognition replaces its earlier hypothesis. Committed chunks
    // retain their original spaces. A cumulative final replaces the prefix.
    const timed = typeof part.startOffset === "string";
    if (timed && !interim && part.startOffset !== item.offset) {
      item.offset = part.startOffset;
      item.prefix = item.text;
    }
    const next = timed && !interim ? item.prefix + text :
      text.startsWith(item.text) ? text : item.text + text;
    if (!interim) item.text = next;
    item.body.textContent = next;
    if (part.finished === true && !interim) {
      item.state.textContent = "";
      item.done = true;
    }
    this.status.textContent = "";
  }

  receive({ input, interim, output, interrupted, complete }) {
    const follow = this.feed.scrollHeight - this.feed.scrollTop - this.feed.clientHeight < 32;
    if (interrupted) {
      this.finish("Interrupted");
      this.interrupted = true;
    }
    if (input) this.update("user", input);
    else this.update("user", interim, true);
    if (!this.interrupted) this.update("assistant", output);
    if (complete) {
      // Speech that interrupted an answer belongs to the following turn.
      if (!this.interrupted) this.finish("");
      this.interrupted = false;
    }
    if (follow) this.feed.scrollTop = this.feed.scrollHeight;
  }

  finish(label = "Partial") {
    const { user, assistant } = this.pending;
    if (!this.pending.next && user && !user.done) user.state.textContent = label === "Interrupted" ? "" : label;
    if (assistant && (!assistant.done || label === "Interrupted")) assistant.state.textContent = label;
    this.pending = this.pending.next ? { user } : {};
  }
}
