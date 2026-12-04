const form = document.getElementById("open-form");
const input = document.getElementById("url");
const error = document.getElementById("error");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  error.hidden = true;
  const url = input.value.trim();
  if (!url) {
    error.textContent = "Please paste a link first.";
    error.hidden = false;
    return;
  }
  try {
    await window.__TAURI__.core.invoke("open_url", { url });
  } catch (err) {
    error.textContent = String(err);
    error.hidden = false;
  }
});