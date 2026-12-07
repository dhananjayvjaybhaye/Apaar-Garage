import { FormActions } from '../ui/button/form-actions';
import { Tilt } from '../motion/tilt';
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { CarViewer } from '../car-viewer/car-viewer';
import { responsiveImage } from '../ui/responsive-image';
import type { Product } from '../catalog/product';
import { show3dPreviews } from '../storefront-options';

@Component({
  selector: 'app-product-media',
  imports: [FormActions, Tilt, CarViewer],
  templateUrl: './product-media.html',
  styleUrl: './product-media.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductMedia {
  protected readonly imageSet = responsiveImage;
  readonly product = input.required<Product>();
  protected readonly imageIndex = linkedSignal({
    source: () => this.product().slug,
    computation: () => 0,
  });
  protected readonly zoomed = signal(false);
  private swipeOrigin?: { x: number; y: number; id: number };

  protected choosePhoto(index: number) {
    this.imageIndex.set(index);
    this.zoomed.set(false);
  }

  protected photoKey(event: KeyboardEvent) {
    const count = this.product().images.length;
    if (count < 2 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1
      : this.adjacentPhoto(event.key === 'ArrowRight' ? 1 : -1);
    this.choosePhoto(index);
    const target = event.target;
    if (target instanceof HTMLButtonElement) {
      target.closest('.thumbnails')?.querySelectorAll('button')[index]?.focus();
    }
  }

  protected startSwipe(event: PointerEvent) {
    if (!event.isPrimary || event.pointerType === 'mouse') return;
    this.swipeOrigin = { x: event.clientX, y: event.clientY, id: event.pointerId };
  }

  protected endSwipe(event: PointerEvent) {
    const start = this.swipeOrigin;
    this.cancelSwipe();
    if (!start || start.id !== event.pointerId || this.product().images.length < 2) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(event.clientY - start.y))
      this.choosePhoto(this.adjacentPhoto(dx < 0 ? 1 : -1));
  }

  protected cancelSwipe() {
    this.swipeOrigin = undefined;
  }

  private adjacentPhoto(direction: number) {
    const count = this.product().images.length;
    return (this.imageIndex() + direction + count) % count;
  }
  readonly initialMode = input<'model' | 'photos'>('model');
  readonly allowModel = input(true);
  readonly keepPhotoDuringLoad = input(false, { transform: booleanAttribute });
  readonly imageSizes = input('(min-width: 80rem) 720px, (min-width: 52rem) 58vw, 100vw');
  protected readonly mode = linkedSignal({
    source: () => this.product().slug,
    computation: () => this.initialMode(),
  });
  protected readonly modelFailed = linkedSignal({
    source: () => this.product().slug,
    computation: () => false,
  });
  protected readonly modelAvailable = computed(
    () => show3dPreviews && Boolean(this.product().glbUrl) && !this.modelFailed(),
  );
  protected readonly showModel = computed(() => this.modelAvailable() && this.mode() === 'model');
  protected readonly modelReady = linkedSignal({
    source: () => this.product().slug,
    computation: () => false,
  });

  protected showPhotos() {
    this.modelReady.set(false);
    this.mode.set('photos');
  }

  protected showPhotosAfterError() {
    this.modelFailed.set(true);
    this.showPhotos();
  }
}
