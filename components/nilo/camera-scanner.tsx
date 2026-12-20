"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "@/hooks/useTranslation";

type DetectorCtor = typeof import("barcode-detector/ponyfill").BarcodeDetector;

// Native BarcodeDetector where it exists (Chrome/Android); iOS/Safari/Firefox lack it, so
// load the zxing-wasm ponyfill on demand there.
async function loadDetector(): Promise<DetectorCtor> {
  const native = (window as Window & { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  return native ?? (await import("barcode-detector/ponyfill")).BarcodeDetector;
}

const FORMATS = ["qr_code", "code_128", "code_39", "code_93", "ean_13", "ean_8", "upc_a", "upc_e", "itf", "data_matrix"] as const;

export default function CameraScanner({ onCode }: { onCode: (code: string) => void }) {
  const { t } = useTranslation("nilo");
  const video = useRef<HTMLVideoElement>(null);
  const [unsupported, setUnsupported] = useState(false);
  const handler = useRef(onCode);
  handler.current = onCode;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let last = "";
    let stop = false;
    Promise.all([loadDetector(), navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } })])
      .then(async ([Ctor, s]) => {
        stream = s;
        if (stop) {
          s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        // NILO labels are QR; parts like tyres carry their maker's 1-D barcode.
        const supported = await Ctor.getSupportedFormats();
        const detector = new Ctor({ formats: FORMATS.filter((f) => supported.includes(f)) });
        if (!video.current) return;
        video.current.srcObject = s;
        await video.current.play();
        while (!stop) {
          const [hit] = await detector.detect(video.current).catch(() => []);
          if (hit && hit.rawValue !== last) {
            last = hit.rawValue;
            handler.current(hit.rawValue);
          }
          await new Promise((r) => setTimeout(r, 300));
        }
      })
      .catch(() => setUnsupported(true));
    return () => {
      stop = true;
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  if (unsupported) return <p className="text-sm text-amber-700">{t("scan.noCamera")}</p>;
  return <video ref={video} className="w-full max-w-sm rounded-md border" muted playsInline />;
}
