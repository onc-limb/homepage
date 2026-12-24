# セキュリティ用の応答ヘッダ

`next.config.mjs` の `headers()` で、すべてのパス（`/:path*`）に次のヘッダを付ける。
一覧は `lib/security-headers.mjs` の 1 か所に置く。

| ヘッダ | 値 | 理由 |
|--------|----|------|
| `Content-Security-Policy` | `frame-ancestors 'none'` | ほかのサイトへの埋め込みを断り、クリックジャッキングを防ぐ |
| `X-Frame-Options` | `DENY` | `frame-ancestors` に対応しないブラウザーでも埋め込みを断る |
| `X-Content-Type-Options` | `nosniff` | ブラウザーが内容から MIME タイプを推測して扱うのを止める |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | ほかのオリジンへはパスとクエリを送らず、HTTPS から HTTP へは何も送らない |

あわせて `poweredByHeader: false` で `X-Powered-By` を消し、使っているフレームワークを応答で知らせないようにする。

## 付けていないもの

- CSP は `frame-ancestors` だけにしている。`script-src` や `default-src` などで読み込み元を絞ると、
  AdSense のスクリプトなどの読み込みが止まるおそれがあるため。
- HSTS と Permissions-Policy は付けていない。

`/_next/static` と public のファイルは Worker を通らず assets から直接返るため、これらのヘッダの対象外（`public/_headers` は置いていない）。

`redirects()` と末尾スラッシュの 308 の応答にも付かない（OpenNext がヘッダを付ける前に返すため）。転送先のページには付く。
