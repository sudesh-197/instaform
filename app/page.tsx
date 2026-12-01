'use client';

import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import Image from 'next/image';

const minimumPhotos = 10;
const maximumPhotos = 20;
const messageLimit = 200;
type Photo = { id: string; src: string; file: File };

const icons: Record<string, ReactNode> = {
  user: <><circle cx="12" cy="7" r="4"/><path d="M3 22v-2a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5v2Z"/></>,
  photo: <><rect x="2" y="2" width="20" height="20" rx="2"/><circle cx="8" cy="8" r="1.3"/><path d="m3 18 5-5 4 4 4-6 5 4"/></>,
  upload: <><path d="M7 18H6a5 5 0 0 1-1-10 7 7 0 0 1 14 1 4.5 4.5 0 1 1 0 9h-2M12 22V11m-4 4 4-4 4 4"/></>,
  shield: <><path d="M12 2c3 2 6 3 9 4v5c0 6-4 9-9 12-5-3-9-6-9-12V6c3-1 6-2 9-4Z"/><path d="m8 12 3 3 5-5"/></>,
  type: <path d="M3 6V3h18v3M12 3v18m-4 0h8"/>,
  reset: <><path d="M21 4v6h-6M3 20v-6h6"/><path d="M21 10a9.1 9.1 0 0 0-16-4M3 14a9.1 9.1 0 0 0 16 4"/></>,
  arrow: <path d="M4 12h15m-7-7 7 7-7 7"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  clock: <><circle cx="12" cy="12" r="10"/><path d="M12 6v6h4"/></>,
  calendar: <><rect x="2" y="4" width="20" height="18" rx="3"/><path d="M7 2v5m10-5v5M2 10h20M7 14h.1m4.9 0h.1m4.9 0h.1M7 18h.1m4.9 0h.1m4.9 0h.1"/></>,
};

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>;
}

const scriptUrl = process.env.NEXT_PUBLIC_APPS_SCRIPT_URL ?? '';
const scriptSecret = process.env.NEXT_PUBLIC_APPS_SCRIPT_SECRET ?? '';

async function callScript(payload: Record<string, unknown>) {
  const response = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, secret: scriptSecret }),
  });
  const result = await response.json();
  if (result.error) throw new Error(result.error);
  return result;
}

async function withRetry<T>(task: () => Promise<T>, tries = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await task(); } catch (error) { if (attempt >= tries) throw error; }
  }
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Shrinks big photos (max 2400px, JPEG) so uploads are fast; falls back to the original.
async function prepare(file: File): Promise<{ name: string; type: string; data: string }> {
  if (file.size > 3 * 1024 * 1024 && file.type !== 'image/gif') {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
      if (blob && blob.size < file.size) {
        return { name: file.name.replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', data: await toBase64(blob) };
      }
    } catch { /* use the original file */ }
  }
  return { name: file.name, type: file.type || 'image/jpeg', data: await toBase64(file) };
}

export default function Home() {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [feedback, setFeedback] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const confirmationHeading = useRef<HTMLHeadingElement>(null);

  function addPhotos(files: FileList | null) {
    if (!files) return;
    const images = Array.from(files).filter((file) => file.type.startsWith('image/'));
    const available = maximumPhotos - photos.length;
    const added = images.slice(0, available).map((file) => ({
      id: crypto.randomUUID(),
      src: URL.createObjectURL(file),
      file,
    }));
    setPhotos([...photos, ...added]);
    setFeedback(images.length < files.length ? 'Choose image files to upload.' :
      images.length > available ? 'You can add up to 20 photos.' : '');
  }

  function releasePhoto(photo: Photo) {
    if (photo.src.startsWith('blob:')) URL.revokeObjectURL(photo.src);
  }

  function reset() {
    photos.forEach(releasePhoto);
    setName('');
    setMessage('');
    setPhotos([]);
    setFeedback('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setFeedback('Enter your name.');
      return;
    }
    if (photos.length < minimumPhotos) {
      setFeedback('Add at least 10 photos before submitting.');
      return;
    }
    setSaving(true);
    setFeedback('');
    try {
      const folderId = (await callScript({ action: 'start' })).folderId;
      for (const [index, { file }] of photos.entries()) {
        setFeedback(`Uploading photo ${index + 1} of ${photos.length}…`);
        const prepared = await prepare(file);
        await withRetry(() => callScript({
          action: 'photo', folderId, fileName: `${index + 1} - ${prepared.name}`,
          mimeType: prepared.type, data: prepared.data,
        }));
      }
      await callScript({ action: 'finish', folderId, name: name.trim(), text: message });
      setFeedback('');
    } catch {
      setFeedback('Could not save your submission. Please check your connection and try again.');
      return;
    } finally {
      setSaving(false);
    }
    setSubmitted(true);
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      confirmationHeading.current?.focus({ preventScroll: true });
    });
  }

  return (
    <main className={submitted ? 'page confirmation-page' : 'page'}>
      <svg className="ribbon ribbon-left" viewBox="0 0 198 168" aria-hidden="true">
        <path d="M-8 165C25 129 85 102 130 62C193 4 151-15 128 34C108-15 71 10 106 69C123 98 145 117 193 135"/>
      </svg>
      <svg className="ribbon ribbon-right" viewBox="0 0 200 145" aria-hidden="true">
        <path d="M1 133C43 118 78 98 101 61C129 13 111-3 102 10C87 30 105 87 199 13"/>
      </svg>
      {submitted ? (
        <section className="card confirmation" aria-labelledby="confirmation-title">
          <span className="fold" aria-hidden="true"/>
          <Image className="love-letter" src="/love-letter.webp" width={271} height={221} alt="" priority/>
          <h1 id="confirmation-title" ref={confirmationHeading} tabIndex={-1}>Thank <span>You!
            <svg className="thank-you-doodle" viewBox="0 0 202 101" fill="none" aria-hidden="true">
              <path d="M2 96c49-9 102-12 152-3m4-52c17-5 39-20 40-30 1-10-11-9-17 2-4-14-13-15-16-7-2 7 1 15 8 25" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </span></h1>
          <p className="confirmation-copy">We’ve received your details.<br/>Our team will create your personalized page<br className="desktop-break"/> and deliver it <strong><Icon name="clock"/> within 24 hours.</strong></p>
          <div className="next-steps">
            <div className="calendar-icon"><Icon name="calendar"/></div>
            <div>
              <h2>What happens next?</h2>
              <ul>
                <li>We’ll review your details</li>
                <li>Design your personalized page</li>
                <li>Share the final link within 24 hours</li>
              </ul>
            </div>
          </div>
          <button className="back-home" type="button" onClick={() => {
            reset();
            setSubmitted(false);
            requestAnimationFrame(() => document.getElementById('form-title')?.focus());
          }}>Back to Form</button>
        </section>
      ) : <>
      <header className="intro">
        <p className="eyebrow">Personalize your experience</p>
        <h1 id="form-title" tabIndex={-1}>Create Your <span>Love Edition</span></h1>
        <p className="subtitle">Fill in the details below and we’ll turn your memories into a beautiful, personalized experience.</p>
      </header>
      <form className="card" onSubmit={submit} aria-busy={saving}>
        <svg className="card-outline" viewBox="0 0 772 878" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id="outline" x2=".75" y2="1">
            <stop stopColor="#704344"/><stop offset=".3" stopColor="#a18e90"/><stop offset=".54" stopColor="#733d3e"/><stop offset=".8" stopColor="#452829"/><stop offset="1" stopColor="#ab4743"/>
          </linearGradient></defs>
          <path d="M29 1H700Q710 1 719 10L761 53Q770 62 770 72L771 850Q771 877 744 877H29Q1 877 1 850V29Q1 1 29 1Z" fill="none" stroke="url(#outline)" strokeWidth="1.4" vectorEffect="non-scaling-stroke"/>
        </svg>
        <span className="fold" aria-hidden="true"/>
        <div className="field name-field">
          <label htmlFor="name"><Icon name="user"/><span>Your Name <b>*</b></span></label>
          <input id="name" name="name" autoComplete="name" required maxLength={150} disabled={saving} placeholder="e.g. John" value={name} onChange={(event) => { setName(event.target.value); setFeedback(''); }}/>
        </div>
        <section className="field photos-field" aria-labelledby="photos-label">
          <div className="field-heading">
            <h2 id="photos-label"><Icon name="photo"/><span>Your Photos <b>*</b></span></h2>
            <span className="photo-count">{photos.length} / <b>{maximumPhotos}</b></span>
          </div>
          <input ref={input} type="file" accept="image/*" multiple hidden onChange={(event) => { addPhotos(event.currentTarget.files); event.currentTarget.value = ''; }}/>
          <div className="photo-grid">
            <button type="button" className="upload" disabled={saving || photos.length >= maximumPhotos} onClick={() => input.current?.click()}>
              <Icon name="upload"/><span>Upload Photos</span><small>(Min. {minimumPhotos})</small>
            </button>
            {photos.map((photo, index) => (
              <div className="photo" key={photo.id}>
                <Image unoptimized fill src={photo.src} alt={`Photo ${index + 1}`}/>
                <button className="remove" type="button" disabled={saving} aria-label={`Remove photo ${index + 1}`} onClick={() => {
                  releasePhoto(photo);
                  setPhotos(photos.filter(({ id }) => id !== photo.id));
                  setFeedback('');
                }}><Icon name="close"/></button>
              </div>
            ))}
          </div>
        </section>
        <aside className="privacy">
          <Icon name="shield"/>
          <p>Your photos and details will be used only for this project. The project team can access them through Google Drive and Sheets.</p>
        </aside>
        <div className="field message-field">
          <label htmlFor="message"><Icon name="type"/><span>Text Replacer <small>(Optional)</small></span></label>
          <div className="message-box">
            <textarea id="message" name="message" maxLength={messageLimit} disabled={saving} placeholder={'e.g. You make my world a little brighter, a little calmer,\nand a lot more special. ♡'} value={message} onChange={(event) => { setMessage(event.target.value); setFeedback(''); }}/>
            <span className="message-count">{message.length} / {messageLimit}</span>
          </div>
        </div>
        <div className="actions">
          <button className="reset" type="button" disabled={saving} onClick={reset}><Icon name="reset"/>Reset</button>
          <button className="submit" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Submit'}<Icon name="arrow"/></button>
        </div>
        {feedback && <p className="feedback" role="status">{feedback}</p>}
      </form>
      </>}
    </main>
  );
}
