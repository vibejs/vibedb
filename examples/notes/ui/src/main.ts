import { createApp } from "@usevibejs/ui";
import { API, createApi } from "./api.ts";
import App from "./App.vibe";

createApp(App).provide(API, createApi()).mount("#app");
