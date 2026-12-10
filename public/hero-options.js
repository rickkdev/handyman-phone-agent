const options = {
  a: ["Option A · Geteilt", "Text und Ergebnis auf einen Blick. Das Telefon bekommt einen festen Platz neben der Botschaft."],
  b: ["Option B · Zentriert", "Die bestehende Richtung, kompakter gesetzt. Anruf und Telefon bilden eine gemeinsame Gruppe."],
  c: ["Option C · Ablauf", "Drei Schritte erklären den Nutzen. Die Breite zeigt den Weg vom Anruf bis zur WhatsApp."],
};
function selectOption(key) {
  const [label, reason] = options[key];
  document.body.dataset.variant = key;
  document.querySelectorAll("[data-option]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.option === key));
  });
  document.querySelector("#option-label").textContent = label;
  document.querySelector("#option-reason").textContent = reason;
  document.querySelector(".recommendation").hidden = key !== "a";
  history.replaceState(null, "", `#${key}`);
}
document.querySelectorAll("[data-option]").forEach(button => {
  button.addEventListener("click", () => selectOption(button.dataset.option));
});
document.querySelector(".option-cta").addEventListener("click", () => {
  document.querySelector(".demo-feedback").hidden = false;
});
selectOption(Object.hasOwn(options, location.hash.slice(1)) ? location.hash.slice(1) : "a");
