// Plugin-Hülle: der ganze Code liegt in der App `diachronic` von obsidian-kit (vendort nach `src/vendor/kit-app/diachronic/`, `tools/kit-sync`).
import { Plugin } from "obsidian";
import { mountDiachronic } from "./vendor/kit-app/diachronic";

export default class DiachronicPlugin extends Plugin {
  async onload(): Promise<void> {
    await mountDiachronic(this);
  }
}
