"""App Store Connect client for Timer release tooling. Credentials remain outside the repository."""
import json
import pathlib
import time
import urllib.error
import urllib.parse
import urllib.request
import jwt

API_BASE = "https://api.appstoreconnect.apple.com"

class ASCClient:
    def __init__(self, key_id: str, issuer_id: str, key_path: pathlib.Path):
        self.key_id = key_id
        self.issuer_id = issuer_id
        self.key = key_path.read_text()

    def _token(self) -> str:
        now = int(time.time())
        return jwt.encode(
            {"iss": self.issuer_id, "iat": now, "exp": now + 900, "aud": "appstoreconnect-v1"},
            self.key,
            algorithm="ES256",
            headers={"kid": self.key_id, "typ": "JWT"},
        )

    def request(self, method: str, path: str, body: dict | None = None, params: dict | None = None):
        url = f"{API_BASE}{path}"
        if params:
            url += "?" + urllib.parse.urlencode(params, doseq=True)
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Authorization", f"Bearer {self._token()}")
        if data:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw.strip() else {}
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")
            raise RuntimeError(f"{method} {path} → {exc.code}\n{detail}") from exc


def find_app(client: ASCClient) -> dict:
    config = json.loads((pathlib.Path(__file__).resolve().parent.parent / 'app.json').read_text())
    bundle = config['expo']['ios']['bundleIdentifier']
    rows = client.request('GET', '/v1/apps', params={'filter[bundleId]': bundle, 'limit': 200})['data']
    apps = [row for row in rows if row['attributes']['bundleId'] == bundle]
    if len(apps) != 1:
        raise RuntimeError('Expected one App Store Connect app for ' + bundle)
    return apps[0]
