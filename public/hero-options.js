const options = {
  a: ["A · Geteilt", "Text und Ergebnis auf einen Blick. Das Telefon steht neben der Botschaft. Meine Empfehlung."],
  b: ["B · Zentriert", "Die bestehende Richtung, kompakter gesetzt. Anruf und Telefon bilden eine gemeinsame Gruppe."],
  c: ["C · Ablauf", "Drei Schritte erklären den Nutzen. Die Breite zeigt den Weg vom Anruf bis zur WhatsApp."],
};
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const template = document.querySelector("#hero-template");
const container = document.querySelector("#options");

function playAnimation(section) {
  section.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
  if (reducedMotion.matches) {
    section.dataset.animation = "complete";
    return;
  }
  section.dataset.animation = "playing";
  const sequence = { duration: 6000, fill: "forwards", easing: "linear" };
  const isFlow = section.dataset.variant === "c";
  section.querySelector(".option-call").animate([
    { opacity: 0, transform: "translateY(12px)", offset: 0 },
    { opacity: 1, transform: "translateY(0)", offset: .1 },
    { opacity: 1, transform: "translateY(0)", offset: 1 },
  ], sequence);
  section.querySelector(".option-bubble").animate([
    { opacity: 0, transform: "scale(.4)", offset: 0 },
    { opacity: 0, transform: "scale(.4)", offset: .12 },
    { opacity: 1, transform: "scale(1)", offset: .28 },
    { opacity: 1, transform: "scale(1)", offset: .5 },
    { opacity: isFlow ? 1 : 0, transform: isFlow ? "scale(1)" : "scale(1.3)", offset: .62 },
    { opacity: isFlow ? 1 : 0, transform: isFlow ? "scale(1)" : "scale(1.3)", offset: 1 },
  ], sequence);
  if (!isFlow) {
    section.querySelector(".option-burst").animate([
      { opacity: 0, transform: "scale(1)", offset: 0 },
      { opacity: 0, transform: "scale(1)", offset: .5 },
      { opacity: 1, transform: "scale(1.15)", offset: .55 },
      { opacity: 0, transform: "scale(1.6)", offset: .7 },
      { opacity: 0, transform: "scale(1.6)", offset: 1 },
    ], sequence);
  }
  section.querySelectorAll(".option-wave i").forEach((bar, index) => {
    bar.animate([{ transform: "scaleY(.25)" }, { transform: "scaleY(1)" }], {
      duration: 450, delay: 900 + index * 65, iterations: 6, direction: "alternate", easing: "ease-in-out",
    });
  });
  const phone = section.querySelector(".phone-slot").animate([
    { opacity: 0, transform: "translateY(15px) scale(.96)", offset: 0 },
    { opacity: 0, transform: "translateY(15px) scale(.96)", offset: .59 },
    { opacity: 1, transform: "translateY(0) scale(1)", offset: .74 },
    { opacity: 1, transform: "translateY(0) scale(1)", offset: 1 },
  ], sequence);
  section.querySelector(".result-caption").animate([
    { opacity: 0, offset: 0 }, { opacity: 0, offset: .7 }, { opacity: 1, offset: .85 }, { opacity: 1, offset: 1 },
  ], sequence);
  phone.onfinish = () => { section.dataset.animation = "complete"; };
}

for (const [key, [title, reason]] of Object.entries(options)) {
  const fragment = template.content.cloneNode(true);
  const section = fragment.querySelector(".hero-option");
  section.id = key;
  section.dataset.variant = key;
  section.dataset.animation = reducedMotion.matches ? "complete" : "waiting";
  section.querySelector(".variant-title").textContent = title;
  section.querySelector(".variant-reason").textContent = reason;
  section.querySelector(".replay-button").setAttribute("aria-label", `${title} erneut abspielen`);
  section.querySelector(".replay-button").addEventListener("click", () => playAnimation(section));
  section.querySelector(".option-cta").addEventListener("click", () => {
    section.querySelector(".demo-feedback").hidden = false;
  });
  container.append(fragment);
}

const observer = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    playAnimation(entry.target.closest(".hero-option"));
    observer.unobserve(entry.target);
  }
}, { threshold: .35 });
document.querySelectorAll(".option-visual").forEach(visual => observer.observe(visual));

function updateSelection() {
  document.querySelectorAll(".option-buttons a").forEach(link => {
    link.setAttribute("aria-current", String(link.hash === location.hash));
  });
}
addEventListener("hashchange", updateSelection);
document.querySelectorAll(".option-buttons a").forEach(link => {
  link.addEventListener("click", event => {
    event.preventDefault();
    history.replaceState(null, "", link.hash);
    document.getElementById(link.hash.slice(1)).scrollIntoView({ block: "start", behavior: "instant" });
    updateSelection();
  });
});
updateSelection();
const initialOption = document.getElementById(location.hash.slice(1));
if (initialOption?.classList.contains("hero-option")) initialOption.scrollIntoView();
