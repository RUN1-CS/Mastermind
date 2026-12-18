import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/noto-sans-jp";
import "./styles/main.css";

import { createApp } from "vue";
import { createPinia } from "pinia";
import { VueQueryPlugin } from "@tanstack/vue-query";
import { createWebHistory } from "vue-router";

import App from "./app/App.vue";
import { createAppI18n } from "./app/i18n";
import { createAppRouter } from "./app/router";
import { loadRuntimeConfig } from "./shared/runtimeConfig";
import { setOrganizationDefaultLocale } from "./shared/locale";

async function start() {
  const config = await loadRuntimeConfig();
  // Applies only when the person has no saved or browser language preference.
  setOrganizationDefaultLocale(config.defaultLocale);
  const i18n = createAppI18n();
  const router = createAppRouter(
    createWebHistory(import.meta.env.BASE_URL),
    i18n,
  );

  const app = createApp(App);
  app.use(createPinia());
  app.use(VueQueryPlugin);
  app.use(i18n);
  app.use(router);

  await router.isReady();
  app.mount("#app");
}

void start();
