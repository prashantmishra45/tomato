import { useState } from 'react';
import { Check, Copy, Lock } from 'lucide-react';
import { Alert, Button } from './ui';

export function WebhookHelper({ orderId, total }: { orderId: string; total: number }) {
  const [copied, setCopied] = useState<'ps' | 'bash' | null>(null);
  const amount = Number(total).toFixed(2);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://tomato-live.indiasouthcentral.cloudapp.azure.com';

  const psCmd = `$base = "${origin}"
$secret = Read-Host "PAYMENT_WEBHOOK_SECRET" -MaskInput
$body = '{"id":"' + [guid]::NewGuid() + '","type":"payment.succeeded","data":{"order_id":"${orderId}","amount":${amount}}}'
$ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$hmac = [Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes($secret))
$sig = ($hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes("$ts.$body")) | ForEach-Object { $_.ToString("x2") }) -join ""
Invoke-RestMethod -Method Post -Uri "$base/api/payments/webhook" -ContentType "application/json" -Headers @{ "X-Signature" = "t=$ts,v1=$sig" } -Body $body`;

  const bashCmd = `BASE="${origin}"
read -rsp "PAYMENT_WEBHOOK_SECRET: " SECRET; echo
EVENT_ID=$(uuidgen | tr '[:upper:]' '[:lower:]')
BODY="{\\"id\\":\\"$EVENT_ID\\",\\"type\\":\\"payment.succeeded\\",\\"data\\":{\\"order_id\\":\\"${orderId}\\",\\"amount\\":${amount}}}"
TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$SECRET" -hex | awk '{print $2}')
curl -fsS -X POST "$BASE/api/payments/webhook" -H 'Content-Type: application/json' -H "X-Signature: t=$TS,v1=$SIG" --data-raw "$BODY"`;

  const copy = async (kind: 'ps' | 'bash', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      // Clipboard API may be unavailable on non-HTTPS origins
    }
  };

  return (
    <div className="space-y-3">
      <Alert tone="info" title="Security boundary: no webhook signing in browser code">
        <p className="leading-relaxed break-words">
          <Lock className="inline h-3 w-3 mr-1 align-[-2px]" />
          <code className="rounded bg-sky-100/80 dark:bg-sky-900/50 px-1 py-0.5 font-mono text-[11px]">
            PAYMENT_WEBHOOK_SECRET
          </code>{' '}
          is never exposed to the browser. Run one of these signed CLI commands to trigger{' '}
          <code className="rounded bg-sky-100/80 dark:bg-sky-900/50 px-1 py-0.5 font-mono text-[11px]">
            POST /api/payments/webhook
          </code>{' '}
          directly against the backend.
        </p>
      </Alert>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-[var(--text-subtle)]">PowerShell (Windows)</span>
          <Button size="sm" variant="ghost" onClick={() => void copy('ps', psCmd)}>
            {copied === 'ps' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied === 'ps' ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text)]">
          {psCmd}
        </pre>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-[var(--text-subtle)]">Bash + OpenSSL (Linux / macOS)</span>
          <Button size="sm" variant="ghost" onClick={() => void copy('bash', bashCmd)}>
            {copied === 'bash' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied === 'bash' ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text)]">
          {bashCmd}
        </pre>
      </div>
    </div>
  );
}
