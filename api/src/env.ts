/** تحميل api/.env بدون مكتبات (Node 24: process.loadEnvFile) */
export function loadEnv(): void {
  try {
    process.loadEnvFile('.env');
  } catch {
    // ما في .env: المتغيرات لازم تكون معرّفة بالبيئة
  }
}
