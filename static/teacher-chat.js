// Shared Studio and private Live message structure. Render untrusted text as text.
function teacherBubble(sender, isError = false) {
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

  msg.append(bubble);
  return { msg, bubble, header };
}
