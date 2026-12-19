import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { client } from '@/lib/api';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { StatusLine } from './ui/misc';

export interface LoginBoxProps {
  title: string;
  description: string;
  hint: string;
  defaultPhone?: string;
  phoneLabel?: string;
  onDone: () => void;
}

/** 远程访问时的登录门槛（本机 127.0.0.1 免登录，不会看到它） */
export function LoginBox({ title, description, hint, defaultPhone = '', phoneLabel = '手机号', onDone }: LoginBoxProps) {
  const [phone, setPhone] = useState(defaultPhone);
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const login = useMutation({
    mutationFn: () => client.login(phone.trim(), password),
    onSuccess: () => {
      setErr('');
      setPassword('');
      onDone();
    },
    onError: (e: Error) => setErr(e.message),
  });

  return (
    <div className="mx-auto my-10 w-[min(92vw,380px)] rounded-card border border-line bg-card p-6 shadow-pop">
      <h1 className="mb-1.5 text-xl font-extrabold">{title}</h1>
      <p className="text-[13px] text-muted">{description}</p>
      <form
        className="mt-4 grid gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate();
        }}
      >
        <label className="grid gap-1 text-[13px] font-semibold text-ink-2">
          {phoneLabel}
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="username" placeholder={phoneLabel === '账号' ? undefined : '运营方邀请时给的手机号'} />
        </label>
        <label className="grid gap-1 text-[13px] font-semibold text-ink-2">
          密码
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        <Button type="submit" variant="primary" disabled={login.isPending}>
          登录
        </Button>
      </form>
      <p className="mt-3 text-[12px] text-muted">{hint}</p>
      <StatusLine bad>{err}</StatusLine>
    </div>
  );
}
