import { FormActions } from '../ui/button/form-actions';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ShopLoading, ShopState } from '../ui/shop-state';
import { AddressDisplay } from '../addresses/address-display';
import type { AddressView } from '../addresses/address';
import { BrandLogo } from '../ui/brand-logo';

interface Invoice {
  invoiceType: 'tax_invoice' | 'bill_of_supply';
  invoiceNumber: string;
  issuedAt: string;
  address?: AddressView;
  seller: { name: string; address?: string; state: string; gstin?: string };
  items: {
    slug: string;
    sku?: string;
    hsn?: string;
    name: string;
    quantity: number;
    unitPricePaise: number;
    discountPaise?: number;
  }[];
  taxBreakup?: {
    gstRatePercent: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
  }[];
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  codFeePaise: number;
  totalPaise: number;
}

@Component({
  selector: 'app-order-invoice',
  imports: [FormActions, CurrencyPipe, DatePipe, RouterLink, ShopLoading, ShopState, BrandLogo, AddressDisplay],
  template: `
    <main class="container invoice" [class.print-document]="invoice.hasValue()">
      @if (invoice.hasValue()) {
        @let bill = invoice.value();
        <app-brand-logo />
        <h1>{{ bill.invoiceType === 'tax_invoice' ? 'Tax invoice' : 'Bill of supply' }}</h1>
        <p>{{ bill.invoiceNumber }} · {{ bill.issuedAt | date: 'mediumDate' : '+0530' }}</p>
        <h2>{{ bill.seller.name }}</h2>
        <p>{{ bill.seller.address }} {{ bill.seller.state }}</p>
        @if (bill.seller.gstin) {
          <p>GSTIN {{ bill.seller.gstin }}</p>
        }
        @if (bill.address; as address) {
          <h2>Delivery address</h2>
          <app-address-display [address]="address" />
        }
        <h2>Items</h2>
        <ul>
          @for (item of bill.items; track item.slug) {
            <li>
              {{ item.name }} × {{ item.quantity }} ·
              {{ item.unitPricePaise / paisePerRupee | currency: 'INR' }} each
            </li>
          }
        </ul>
        @if (bill.taxBreakup?.length) {
          <h2>Included taxes</h2>
          <ul>
            @for (tax of bill.taxBreakup; track tax.gstRatePercent) {
              <li>
                <strong>GST {{ tax.gstRatePercent }}%</strong>
                @if (tax.igstPaise) {
                  · IGST {{ tax.igstPaise / paisePerRupee | currency: 'INR' }}
                } @else if (tax.cgstPaise || tax.sgstPaise) {
                  · CGST {{ tax.cgstPaise / paisePerRupee | currency: 'INR' }} · SGST
                  {{ tax.sgstPaise / paisePerRupee | currency: 'INR' }}
                }
              </li>
            }
          </ul>
        }
        <p>Merchandise {{ bill.subtotalPaise / paisePerRupee | currency: 'INR' }}</p>
        @if (bill.discountPaise) {
          <p>Discount {{ bill.discountPaise / paisePerRupee | currency: 'INR' }}</p>
        }
        @if (bill.shippingPaise) {
          <p>Delivery {{ bill.shippingPaise / paisePerRupee | currency: 'INR' }}</p>
        }
        @if (bill.codFeePaise) {
          <p>COD fee {{ bill.codFeePaise / paisePerRupee | currency: 'INR' }}</p>
        }
        <p>
          <strong>Order total {{ bill.totalPaise / paisePerRupee | currency: 'INR' }}</strong>
        </p>
      } @else {
        <h1>Order invoice</h1>
        @if (invoice.isLoading()) {
          <app-shop-loading label="Loading invoice…" />
        } @else {
          <app-shop-state
            title="Invoice unavailable"
            [message]="adminInvoice ? 'Invoices become available after dispatch.' : 'Open this page from the account or browser used for checkout after dispatch.'"
            [retryable]="true"
            (retry)="invoice.reload()"
          />
        }
      }
      <app-form-actions class="no-print">
        @if (number(); as orderNumber) {
          <a class="secondary-button" [routerLink]="[adminInvoice ? '/admin/orders' : '/track-order', orderNumber]">
            {{ adminInvoice ? 'Back to order' : 'Back to tracking' }}
          </a>
        }
        @if (invoice.hasValue()) {
          <button actionPrimary class="primary-button" type="button" (click)="print()">Print invoice</button>
        }
      </app-form-actions>
    </main>
  `,
  styles: `
    .invoice {
      padding-block: 2rem 5rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrderInvoice {
  protected print() {
    window.print();
  }

  protected readonly paisePerRupee = 100;
  private readonly route = inject(ActivatedRoute);
  protected readonly adminInvoice = this.route.snapshot.data['adminInvoice'] === true;
  protected readonly number = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('orderNumber'))),
  );
  protected readonly invoice = httpResource<Invoice>(() => {
    const number = this.number();
    const base = this.adminInvoice ? '/api/admin/orders/' : '/api/orders/';
    return number ? base + encodeURIComponent(number) + '/invoice' : undefined;
  });
}
