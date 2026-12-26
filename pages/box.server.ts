import { defineHead } from "void";
import { t } from "../src/text/index.ts";

export const head = defineHead(() => ({
  title: `${t("box.title")}　${t("app.title")}`,
}));
