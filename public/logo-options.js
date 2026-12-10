document.querySelectorAll("[data-demo], .option-cta").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelector("#preview-feedback").hidden = false;
  });
});
