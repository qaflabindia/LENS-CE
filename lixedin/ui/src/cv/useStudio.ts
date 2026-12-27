import { useRef, useState } from 'react';
import { api } from '../api';
import { carryLayers, withCustom, withTheme, type Custom, type ThemeKey } from './look';
import {
  applyPatch,
  emptyAssets,
  templates,
  validate,
  type Assets,
  type Design,
  type Block,
  type Style,
} from './templates';

async function readImage(file: File) {
  if (
    file.size > 5 * 1024 * 1024 ||
    !['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.type)
  )
    throw Error('Choose a PNG, JPEG, WebP or SVG up to 5 MB.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    const ratio = Math.min(
      file.type === 'image/svg+xml' ? 4 : 1,
      720 / Math.max(img.naturalWidth, img.naturalHeight),
    );
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    throw Error('Could not read this image. Try a PNG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
type Patch = Partial<Style> & { first?: Block };
export function useStudio() {
  const [history, save] = useState([templates[0]]);
  const [index, at] = useState(0);
  const design = history[index];
  const [assets, setAssets] = useState(emptyAssets);
  const [status, tell] = useState('');
  const [pending, start] = useState(false);
  const cache = useRef(new Map<string, Patch>());
  function update(next: Design) {
    validate(next);
    if (JSON.stringify(next) === JSON.stringify(design)) {
      tell('Already using those settings.');
      return;
    }
    const list = [...history.slice(0, index + 1), next].slice(-40);
    save(list);
    at(list.length - 1);
    tell('');
  }
  function asset(p: Partial<Assets>) {
    setAssets((v) => ({ ...v, ...p }));
  }
  async function run(action: () => Promise<void>) {
    start(true);
    tell('');
    try {
      await action();
    } catch (e) {
      tell(
        (e as { response?: { data?: { error?: string } } }).response?.data?.error ||
          (e instanceof Error ? e.message : 'Could not apply that change.'),
      );
    } finally {
      start(false);
    }
  }
  function upload(key: 'photo' | 'logo' | 'template', file: File) {
    return run(async () => {
      if (key !== 'template') {
        asset({ [key]: await readImage(file) });
        return;
      }
      if (file.size > 32768) throw Error('Template files must be under 32 KB.');
      try {
        update(validate(JSON.parse(await file.text())));
      } catch {
        throw Error(
          'Invalid template. Import a LixedIn version 1 design JSON with each section listed once.',
        );
      }
      tell('Template loaded. Your content is unchanged.');
    });
  }
  function request(model: string, instruction: string, fresh: boolean) {
    return run(async () => {
      const base = fresh ? carryLayers(templates[0], design) : design;
      const body = { model, instruction: instruction.trim(), current: base.style };
      const id = JSON.stringify(body);
      const saved = cache.current.get(id);
      const patch = saved ?? (await api.post<{ data: Patch }>('/api/me/career/design', body)).data.data;
      const next = applyPatch(base, patch);
      if (cache.current.size >= 25) cache.current.clear();
      cache.current.set(id, patch);
      if (JSON.stringify(next) === JSON.stringify(design)) {
        tell('No visual change. Try a more specific instruction.');
        return;
      }
      update({ ...next, name: fresh ? 'Custom design' : design.name });
      tell((saved ? 'Reused design' : 'Applied') + ' · ' + Object.keys(patch).join(', '));
    });
  }
  function download(name: string) {
    const next = validate({ ...design, name: name.trim() || design.name });
    update(next);
    const a = document.createElement('a');
    a.download = next.name.replace(/[^a-z0-9_-]/gi, '-') + '.lixedin.json';
    a.href = URL.createObjectURL(new Blob([JSON.stringify(next, null, 2)], { type: 'application/json' }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  return {
    design,
    assets,
    asset,
    status,
    pending,
    request,
    upload,
    download,
    update,
    patch: (p: Patch) => update(applyPatch(design, p)),
    theme: (key?: ThemeKey) => update(withTheme(design, key)),
    custom: (next: Custom) => update(withCustom(design, next)),
    undo:
      index > 0
        ? () => {
            at(index - 1);
            tell('');
          }
        : undefined,
    redo:
      index < history.length - 1
        ? () => {
            at(index + 1);
            tell('');
          }
        : undefined,
  };
}
