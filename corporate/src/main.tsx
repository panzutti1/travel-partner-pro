import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/cairo/400.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import "@fontsource/cairo/800.css";
import { App } from "./App";
import { LangProvider } from "./i18n";
import { CSS } from "./styles";
import { COMPANY_LOGO } from "./api";

const style = document.createElement("style");
style.textContent = CSS + "html,body{margin:0}";
document.head.appendChild(style);
document.body.classList.add("ltc");
if (COMPANY_LOGO)
  document.querySelector<HTMLLinkElement>("link[rel=icon]")?.setAttribute("href", COMPANY_LOGO);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LangProvider doc>
      <App />
    </LangProvider>
  </StrictMode>,
);
