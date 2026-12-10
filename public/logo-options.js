const logos = {
  smile: "01-smile",
  hello: "02-hello",
  loop: "03-loop",
  perch: "04-perch",
};

const callSymbol = document.querySelector(".call-symbol");
const callLogo = document.createElement("img");
callLogo.alt = "";
callLogo.dataset.logo = "";
callSymbol.replaceChildren(callLogo);
document.querySelector(".wa-avatar img").dataset.logo = "";

function showLogo() {
  const key = location.hash.slice(1);
  const selected = Object.hasOwn(logos, key) ? key : document.body.dataset.logo || "smile";
  document.body.dataset.logo = selected;
  document.querySelectorAll("[data-logo]:not(body)").forEach(image => {
    image.src = `/logo-options/${logos[selected]}-large.png`;
  });
  document.querySelectorAll(".comparison nav a").forEach(link => {
    link.setAttribute("aria-current", String(link.hash === `#${selected}`));
  });
}

addEventListener("hashchange", showLogo);
showLogo();
document.querySelectorAll("[data-demo], .option-cta").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelector("#preview-feedback").hidden = false;
  });
});
