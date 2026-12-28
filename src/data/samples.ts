import first from "./art/sample-0.webp?inline";
import second from "./art/sample-1.webp?inline";
import third from "./art/sample-2.webp?inline";

/** 通信できないときに読める見本の手紙。どれも NOAA GFS の実際の空（2026 年 12 月 25 日に取得した予報）。 */
export const SAMPLES = [
  "AQABEPc3uQPyazKjoCQT5Y2B5Yud5bKzIOeZvemKgOiNmBIoK9D93woyJkT9yx88Ib_93yRGHdn-GjdQGmD-VjpaFz3-fEtkFGT-qTNuEcT-0xt4D1X-7xKCDRT--RyMCvz_A2KWCQP_KGSgByT_UGSqBVv_eGG0A6b_kGC5AtP_nmC-AgX_q2DIAHX_xWAD",
  "AQABENI3NwASay2yACQG5pyt5bmMEigsU_2yFDIm0_3LHzwiSf3uZEYeUv5BZFAayf5_ZFoXm_6dOWQUt_7HUG4SEv7cXXgPoP8CY4INV_8mXowLNP88VpYJMf9RUaAHTf9dW6oFg_95X7QDzf-aV7kC-f-rU74CKv-6UcgAmP_TVPo",
  "AQABDqE2PQAZay71cCQG6ZW35bKhEigs5_3zCjInQv4MCTwiiv5ICkYedP6DEFAa0f7CEloXh_77C2QUif8QA24R0_8LA3gPYP7ZToINIv78SYwLBf8dZJYJCP9CZKAHJP9uYqoFVf-WWLQDmv-8SLkCxP_QQL4B8f_jOsgAWAALNf0",
];

/** 見本の空で育つ結晶の絵。通信できない画面で使うので、コードの中に入れておく。scripts/samples.mjs で作る */
export const SAMPLE_ART = [first, second, third];
