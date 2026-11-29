import type { NextConfig } from 'next';

// المتصفحات بتحكي مع الواجهة بس (المنفذ 3000). الواجهة بتمرّر /api/* للـ API على نفس الجهاز،
// فالـ API ما بيكون مفتوح على الشبكة، والـ cookie بتضل على نفس العنوان.
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000';

const config: NextConfig = {
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/:path*` }];
  },
};

export default config;
