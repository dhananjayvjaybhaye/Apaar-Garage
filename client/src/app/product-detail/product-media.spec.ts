import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { Product } from '../catalog/product';
import { ProductMedia } from './product-media';

const image = '/api/uploads/71eddbbd-70e3-4435-abb6-c5ffa69de124-w1200.webp';

function render(images: string[]) {
  const fixture = TestBed.createComponent(ProductMedia);
  fixture.componentRef.setInput('product', {
    slug: 'test-rc-car',
    name: 'RC Car',
    images,
    imageAlts: ['Front', 'Rear'],
  } as Product);
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

describe('product gallery', () => {
  it('serves a responsive primary and switches lazy photos with the keyboard and swipe', () => {
    const { fixture, root } = render([image, '/rear.webp']);
    const main = () => root.querySelector<HTMLImageElement>('.gallery-image img')!;
    expect(main().getAttribute('srcset')).toContain('-w320.webp 320w');
    expect(main().getAttribute('srcset')).toContain('-w640.webp 640w');
    expect(main().getAttribute('srcset')).toContain('-w1200.webp 1200w');
    expect(main().getAttribute('alt')).toBe('Front');
    root.querySelector('.thumbnails button')!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
        cancelable: true,
      }),
    );
    fixture.detectChanges();
    expect(main().getAttribute('src')).toBe('/rear.webp');
    expect(main().getAttribute('loading')).toBe('lazy');
    expect(main().getAttribute('alt')).toBe('Rear');
    expect(root.querySelector('[aria-label="Show photo 2"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );

    const stage = root.querySelector('.gallery-image')!;
    for (const [type, clientX] of [
      ['pointerdown', 120],
      ['pointerup', 40],
    ] as const) {
      const event = new Event(type);
      Object.assign(event, {
        pointerId: 1,
        isPrimary: true,
        pointerType: 'touch',
        clientX,
        clientY: 20,
      });
      stage.dispatchEvent(event);
    }
    fixture.detectChanges();
    expect(main().getAttribute('alt')).toBe('Front');
  });

  it('shows a placeholder when there are no photos', () => {
    const { root } = render([]);
    expect(root.querySelector('.placeholder')?.textContent).toContain('No photos available.');
    expect(root.querySelector('img')).toBeNull();
  });
});
