import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AdminSessionStore } from '../admin-session-store';
import { AdminProductMedia } from './admin-product-media';
import { imageMaxBytes } from './admin-products.config';
import type { AdminImage } from './admin-product-types';

function render(images: AdminImage[] = []) {
  const upload = vi.fn();
  TestBed.configureTestingModule({
    providers: [{ provide: AdminSessionStore, useValue: { upload } }],
  });
  const fixture = TestBed.createComponent(AdminProductMedia);
  fixture.componentRef.setInput('images', images);
  fixture.componentInstance.imagesChanged.subscribe((value) =>
    fixture.componentRef.setInput('images', value),
  );
  fixture.detectChanges();
  return { fixture, upload, root: fixture.nativeElement as HTMLElement };
}

describe('admin product media', () => {
  it('reports errors per file, shows upload progress and stops at eight images', async () => {
    const initial = Array.from({ length: 7 }, (_, index) => ({
      url: '/photo-' + index + '.webp',
      alt: '',
    }));
    const { fixture, upload, root } = render(initial);
    let finish!: (value: { url: string }) => void;
    upload.mockImplementation((_url, _file, _mime, progress: (percent: number) => void) => {
      progress(50);
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    const files = [
      new File(['gif'], 'bad.gif', { type: 'image/gif' }),
      new File([new Uint8Array(imageMaxBytes + 1)], 'oversize.jpg', { type: 'image/jpeg' }),
      new File(['valid'], 'accepted.webp', { type: 'image/webp' }),
      new File(['valid'], 'ninth.png', { type: 'image/png' }),
    ];
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files } });
    root.querySelector('.dropzone')!.dispatchEvent(drop);
    fixture.detectChanges();
    expect(root.querySelector('progress')?.getAttribute('aria-label')).toBe(
      'Uploading accepted.webp',
    );
    expect(root.querySelector('progress')?.value).toBe(50);
    finish({ url: '/accepted.webp' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(root.textContent).toContain('8 of 8 images');
    expect(root.querySelector('.media-uploads')?.textContent).toContain('ninth.png');
    expect(root.querySelector('.media-uploads')?.textContent).toContain(
      'The product already has 8 images.',
    );
    expect(root.querySelectorAll('.media-uploads [role="alert"]')).toHaveLength(3);
  });

  it('keeps alt text with each photo when moving it or setting the primary', () => {
    const images = [
      { url: '/front.webp', alt: 'Front' },
      { url: '/side.webp', alt: 'Side' },
      { url: '/back.webp', alt: 'Back' },
    ];
    const { fixture, root } = render(images);
    const emitted = vi.fn();
    fixture.componentInstance.imagesChanged.subscribe(emitted);
    root.querySelector<HTMLButtonElement>('[aria-label="Move image 3 up"]')!.click();
    fixture.detectChanges();
    expect(emitted).toHaveBeenLastCalledWith([images[0], images[2], images[1]]);
    const second = root.querySelectorAll('.media-grid li')[1];
    [...second.querySelectorAll('button')]
      .find((button) => button.textContent?.trim() === 'Set primary')!
      .click();
    fixture.detectChanges();
    expect(emitted).toHaveBeenLastCalledWith([images[2], images[0], images[1]]);
    root.querySelector<HTMLButtonElement>('[aria-label="Delete image 1"]')!.click();
    expect(emitted).toHaveBeenLastCalledWith([images[0], images[1]]);
  });
});
