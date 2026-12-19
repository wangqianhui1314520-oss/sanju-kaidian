import { useCallback, useEffect, useRef, useState } from 'react';

/* 语音输入（Edge / Chrome）。浏览器只在安全上下文提供识别能力：
   本机 http://127.0.0.1 可以用；手机通过局域网 http 打开时不可用，按钮自动隐藏。 */

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;

export function useSpeech(onText: (text: string) => void) {
  const supported = !!Ctor && window.isSecureContext;
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const cb = useRef(onText);
  cb.current = onText;

  const stop = useCallback(() => {
    recRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    if (!Ctor || recRef.current) return;
    const rec = new Ctor();
    rec.lang = 'zh-CN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let t = '';
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      cb.current(t);
    };
    const done = () => {
      recRef.current = null;
      setListening(false);
    };
    rec.onend = done;
    rec.onerror = done;
    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      done();
    }
  }, []);

  const toggle = useCallback(() => {
    if (recRef.current) stop();
    else start();
  }, [start, stop]);

  useEffect(
    () => () => {
      recRef.current?.stop();
    },
    [],
  );

  return { supported, listening, toggle, stop };
}
