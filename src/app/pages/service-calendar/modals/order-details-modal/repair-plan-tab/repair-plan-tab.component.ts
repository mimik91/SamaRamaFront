import {
  Component,
  Input,
  OnInit,
  OnDestroy,
  inject,
  PLATFORM_ID,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CommonModule, isPlatformBrowser, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { PricelistService } from '../../../../service-admin-panel/service-admin-pricelist/pricelist.service';
import { ServicePackagesService } from '../../../../service-admin-panel/service-admin-pricelist/service-packages.service';
import { PartCatalogService } from '../../../../service-admin-panel/service-admin-pricelist/part-catalog.service';
import { ServiceCalendarService } from '../../../services/service-calendar.service';
import { NotificationService } from '../../../../../core/notification.service';
import { CalendarOrder } from '../../../../../shared/models/service-calendar.models';
import {
  ServicePackageDto,
  filterPackagesByBikeType,
} from '../../../../../shared/models/service-packages.models';
import { PricelistItemWithPrice } from '../../../../../shared/models/service-pricelist.models';
import { MyPartPriceDto } from '../../../../../shared/models/part-catalog.models';
import {
  RepairPlanLineItem,
  RepairPlanResponse,
  SaveRepairPlanRequest,
} from '../../../../../shared/models/repair-plan.models';

@Component({
  selector: 'app-repair-plan-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, DecimalPipe],
  templateUrl: './repair-plan-tab.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./repair-plan-tab.component.css'],
})
export class RepairPlanTabComponent implements OnInit, OnDestroy {
  private pricelistService = inject(PricelistService);
  private packagesService = inject(ServicePackagesService);
  private partCatalogService = inject(PartCatalogService);
  private calendarService = inject(ServiceCalendarService);
  private notificationService = inject(NotificationService);
  private platformId = inject(PLATFORM_ID);

  @Input() order!: CalendarOrder;
  @Input() serviceId!: number;

  isLoading = true;
  loadError = false;

  packagesForBikeType: ServicePackageDto[] = [];
  allPricelistItems: PricelistItemWithPrice[] = [];
  allPartCatalogItems: MyPartPriceDto[] = [];

  selectedPackage: ServicePackageDto | null = null;
  /** Cena pakietu w tym konkretnym planie — domyślnie cena z cennika, ale serwis może ją nadpisać dla tego zlecenia */
  packagePriceOverride: number | null = null;
  /** Zużyte części — zawsze wolny tekst + ręczna cena, bez katalogu */
  partItems: RepairPlanLineItem[] = [];
  /** Wykonane usługi — jak dotychczas, autocomplete z cennika serwisu lub wolny tekst */
  serviceItems: RepairPlanLineItem[] = [];
  customTotalEnabled = false;
  customTotalValue: number | null = null;
  notes = '';

  newPartName = '';
  private selectedPartAutocompleteItem: MyPartPriceDto | null = null;
  partAutocompleteResults: MyPartPriceDto[] = [];
  showPartAutocomplete = false;
  focusedPartAutocompleteIndex = -1;

  newItemName = '';
  newItemPrice: number | null = null;
  private selectedAutocompleteItem: PricelistItemWithPrice | null = null;
  autocompleteResults: PricelistItemWithPrice[] = [];
  showAutocomplete = false;
  focusedAutocompleteIndex = -1;

  savedAt: Date | null = null;

  /** Zserializowany stan planu tuż po wczytaniu — pozwala wykryć, czy serwis cokolwiek zmienił */
  private baselineRequest: string | null = null;

  showSendPopup = false;
  isSaving = false;
  isSending = false;

  /** Status ostatnio wczytanego planu — null dopóki nic nie wysłano (czysty szkic) */
  planStatus: RepairPlanResponse['status'] | null = null;
  planRequiresConfirmation = false;
  /** Klient przy potwierdzaniu zrezygnował z całego pakietu — tylko do odczytu, ustawiane przez klienta */
  planPackageExcluded = false;

  /**
   * Plan serwisu ekspresowego: pakiet opłacony przy rezerwacji. Serwis widzi tylko zakres prac z pakietu (bez ceny)
   * i dodaje części/usługi ponad pakiet — tylko za nie klient płaci dopłatę. Pakiet nie pochodzi z cennika tego serwisu.
   */
  expressPlan = false;
  expressPackageName: string | null = null;
  expressPackageDescription: string | null = null;
  /** Dodatki zaakceptowane przez klienta, dotychczasowe wpłaty i kwota „do zapłaty" (plan ekspresowy) */
  planAcceptedTotal = 0;
  planAmountPaid = 0;
  planAmountDue = 0;

  readonly planStatusLabels: Record<string, string> = {
    SENT_TO_CLIENT: 'Wysłany — czeka na klienta',
    ACCEPTED: 'Zaakceptowany przez klienta',
    REJECTED: 'Odrzucony przez klienta',
  };

  get packageCost(): number {
    // w planie ekspresowym cena pakietu jest tajna dla serwisu i nie wchodzi do jego sum
    return this.expressPlan || this.planPackageExcluded
      ? 0
      : (this.packagePriceOverride ?? this.selectedPackage?.price ?? 0);
  }
  /** Zakres prac z pakietu ekspresowego — kolejne linie opisu pakietu */
  get expressScopeLines(): string[] {
    return (this.expressPackageDescription ?? '')
      .split('\n')
      .map((line) => line.replace(/^[-–•]\s*/, '').trim())
      .filter((line) => line.length > 0);
  }
  get itemsCost(): number {
    return this.allLineItems
      .filter((i) => !i.excluded)
      .reduce((s, i) => s + i.price, 0);
  }
  get allLineItems(): RepairPlanLineItem[] {
    return [...this.partItems, ...this.serviceItems];
  }
  get lineItemsCount(): number {
    return this.partItems.length + this.serviceItems.length;
  }
  get calculatedTotal(): number {
    return this.packageCost + this.itemsCost;
  }
  get finalTotal(): number {
    return this.customTotalEnabled
      ? (this.customTotalValue ?? 0)
      : this.calculatedTotal;
  }
  get bikeTypeLabel(): string {
    return this.order.bicycleType || 'Nieokreślony';
  }

  ngOnInit(): void {
    this.loadData();
  }

  loadData(): void {
    this.isLoading = true;
    this.loadError = false;

    forkJoin({
      config: this.packagesService.getMyPackagesConfig(this.serviceId),
      availableItems: this.pricelistService.getAllAvailableItems(),
      servicePricelist: this.pricelistService.getMyPricelist(this.serviceId),
      partPrices: this.partCatalogService.getMyPartPrices(this.serviceId),
      existingPlan: this.calendarService.getRepairPlan(
        this.serviceId,
        this.order.id,
      ),
    }).subscribe({
      next: ({
        config,
        availableItems,
        servicePricelist,
        partPrices,
        existingPlan,
      }) => {
        const activePackages = config.packages.filter((p) => p.active);
        const bikeType = this.order.bicycleType ?? null;
        const filtered = bikeType
          ? filterPackagesByBikeType(activePackages, bikeType)
          : activePackages;
        this.packagesForBikeType =
          filtered.length > 0 ? filtered : activePackages;

        const categoriesWithPrices = this.pricelistService.mergeItemsWithPrices(
          availableItems,
          servicePricelist,
        );
        this.allPricelistItems = categoriesWithPrices.flatMap((c) => c.items);
        this.allPartCatalogItems = partPrices;

        if (existingPlan) {
          this.applyPlanFromResponse(existingPlan);
        }

        this.isLoading = false;
        this.baselineRequest = JSON.stringify(this.buildRequest());
      },
      error: () => {
        this.isLoading = false;
        this.loadError = true;
      },
    });
  }

  private applyPlanFromResponse(plan: RepairPlanResponse): void {
    this.expressPlan = plan.expressPlan === true;
    this.planAcceptedTotal = plan.acceptedTotal ?? 0;
    this.planAmountPaid = plan.amountPaid ?? 0;
    this.planAmountDue = plan.amountDue ?? 0;
    if (this.expressPlan) {
      this.expressPackageName = plan.packageName;
      this.expressPackageDescription = plan.packageDescription;
    } else if (plan.packageId !== null) {
      this.selectedPackage =
        this.packagesForBikeType.find((p) => p.id === plan.packageId) ?? null;
      this.packagePriceOverride = plan.packagePriceSnapshot;
    }
    const mapped: RepairPlanLineItem[] = plan.items.map((item) => ({
      pricelistItemId: item.pricelistItemId,
      partCatalogItemId: item.partCatalogItemId,
      name: item.name,
      price: item.price,
      type: item.type,
      excluded: item.excluded,
    }));
    this.partItems = mapped.filter((i) => i.type === 'PART');
    this.serviceItems = mapped.filter((i) => i.type === 'SERVICE');
    if (plan.customTotal !== null) {
      this.customTotalEnabled = true;
      this.customTotalValue = plan.customTotal;
    }
    this.notes = plan.notes ?? '';
    this.savedAt = new Date(plan.updatedAt);
    this.planStatus = plan.status;
    this.planRequiresConfirmation = plan.requiresConfirmation;
    this.planPackageExcluded = plan.packageExcluded;
  }

  selectPackage(pkg: ServicePackageDto): void {
    this.selectedPackage = this.selectedPackage?.id === pkg.id ? null : pkg;
    this.packagePriceOverride = this.selectedPackage?.price ?? null;
    this.resetCustomTotal();
  }

  updatePackagePrice(value: number): void {
    this.packagePriceOverride = value ?? 0;
    this.resetCustomTotal();
  }

  onNewItemNameInput(): void {
    this.selectedAutocompleteItem = null;
    this.focusedAutocompleteIndex = -1;
    const q = this.newItemName.toLowerCase().trim();
    if (!q) {
      this.autocompleteResults = [];
      this.showAutocomplete = false;
      return;
    }
    this.autocompleteResults = this.allPricelistItems
      .filter((item) => item.name.toLowerCase().includes(q))
      .slice(0, 8);
    this.showAutocomplete = this.autocompleteResults.length > 0;
  }

  selectAutocompleteItem(item: PricelistItemWithPrice): void {
    this.serviceItems.push({
      pricelistItemId: item.id,
      partCatalogItemId: null,
      name: item.name,
      price: item.price ?? 0,
      type: 'SERVICE',
    });
    this.newItemName = '';
    this.selectedAutocompleteItem = null;
    this.autocompleteResults = [];
    this.showAutocomplete = false;
    this.focusedAutocompleteIndex = -1;
  }

  onAutocompleteBlur(): void {
    setTimeout(() => {
      this.showAutocomplete = false;
      this.focusedAutocompleteIndex = -1;
    }, 150);
  }

  onNewItemNameKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!this.showAutocomplete) return;
      this.focusedAutocompleteIndex = Math.min(
        this.focusedAutocompleteIndex + 1,
        this.autocompleteResults.length - 1,
      );
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!this.showAutocomplete) return;
      this.focusedAutocompleteIndex = Math.max(
        this.focusedAutocompleteIndex - 1,
        -1,
      );
      return;
    }
    if (event.key === 'Escape') {
      this.showAutocomplete = false;
      this.focusedAutocompleteIndex = -1;
      return;
    }
    if (event.key === 'Enter') {
      if (this.showAutocomplete && this.focusedAutocompleteIndex >= 0) {
        event.preventDefault();
        this.selectAutocompleteItem(
          this.autocompleteResults[this.focusedAutocompleteIndex],
        );
        return;
      }
      const name = this.newItemName.trim();
      if (!name) return;
      this.serviceItems.push({
        pricelistItemId: null,
        partCatalogItemId: null,
        name,
        price: 0,
        type: 'SERVICE',
      });
      this.newItemName = '';
      this.selectedAutocompleteItem = null;
      this.autocompleteResults = [];
      this.showAutocomplete = false;
      this.focusedAutocompleteIndex = -1;
    }
  }

  addLineItem(): void {
    const name = this.newItemName.trim();
    if (!name) return;
    this.serviceItems.push({
      pricelistItemId: this.selectedAutocompleteItem?.id ?? null,
      partCatalogItemId: null,
      name,
      price: 0,
      type: 'SERVICE',
    });
    this.newItemName = '';
    this.selectedAutocompleteItem = null;
    this.autocompleteResults = [];
    this.showAutocomplete = false;
    this.focusedAutocompleteIndex = -1;
  }

  // ===== Autocomplete części (katalog części) =====

  onNewPartNameInput(): void {
    this.selectedPartAutocompleteItem = null;
    this.focusedPartAutocompleteIndex = -1;
    const q = this.newPartName.toLowerCase().trim();
    if (!q) {
      this.partAutocompleteResults = [];
      this.showPartAutocomplete = false;
      return;
    }
    this.partAutocompleteResults = this.allPartCatalogItems
      .filter((item) => item.name.toLowerCase().includes(q))
      .slice(0, 8);
    this.showPartAutocomplete = this.partAutocompleteResults.length > 0;
  }

  selectPartAutocompleteItem(item: MyPartPriceDto): void {
    this.partItems.push({
      pricelistItemId: null,
      partCatalogItemId: item.partCatalogItemId,
      name: item.name,
      // Podpowiadamy ostatnią znaną cenę tego serwisu dla tej części, jeśli ją mamy — serwis może
      // ją i tak zmienić w wierszu, co ponownie nadpisze cenę w katalogu (auto-sync).
      price: item.price ?? 0,
      type: 'PART',
    });
    this.newPartName = '';
    this.selectedPartAutocompleteItem = null;
    this.partAutocompleteResults = [];
    this.showPartAutocomplete = false;
    this.focusedPartAutocompleteIndex = -1;
  }

  onPartAutocompleteBlur(): void {
    setTimeout(() => {
      this.showPartAutocomplete = false;
      this.focusedPartAutocompleteIndex = -1;
    }, 150);
  }

  onNewPartNameKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!this.showPartAutocomplete) return;
      this.focusedPartAutocompleteIndex = Math.min(
        this.focusedPartAutocompleteIndex + 1,
        this.partAutocompleteResults.length - 1,
      );
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!this.showPartAutocomplete) return;
      this.focusedPartAutocompleteIndex = Math.max(
        this.focusedPartAutocompleteIndex - 1,
        -1,
      );
      return;
    }
    if (event.key === 'Escape') {
      this.showPartAutocomplete = false;
      this.focusedPartAutocompleteIndex = -1;
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (this.showPartAutocomplete && this.focusedPartAutocompleteIndex >= 0) {
        this.selectPartAutocompleteItem(
          this.partAutocompleteResults[this.focusedPartAutocompleteIndex],
        );
        return;
      }
      this.addPartItem();
    }
  }

  addPartItem(): void {
    const name = this.newPartName.trim();
    if (!name) return;
    this.partItems.push({
      pricelistItemId: null,
      partCatalogItemId:
        this.selectedPartAutocompleteItem?.partCatalogItemId ?? null,
      name,
      // Cena uzupełniana później, bezpośrednio w wierszu listy (updatePartItemPrice) —
      // przy dodawaniu części zwykle jeszcze jej nie znamy.
      price: 0,
      type: 'PART',
    });
    this.newPartName = '';
    this.selectedPartAutocompleteItem = null;
    this.partAutocompleteResults = [];
    this.showPartAutocomplete = false;
    this.focusedPartAutocompleteIndex = -1;
  }

  removePartItem(index: number): void {
    this.partItems.splice(index, 1);
  }

  updatePartItemPrice(index: number, value: number): void {
    this.partItems[index].price = value ?? 0;
    this.resetCustomTotal();
  }

  removeServiceItem(index: number): void {
    this.serviceItems.splice(index, 1);
  }

  updateServiceItemPrice(index: number, value: number): void {
    this.serviceItems[index].price = value ?? 0;
    this.resetCustomTotal();
  }

  private resetCustomTotal(): void {
    this.customTotalEnabled = false;
    this.customTotalValue = null;
  }

  onCustomTotalToggle(): void {
    if (this.customTotalEnabled) {
      this.customTotalValue = this.calculatedTotal;
    } else {
      this.customTotalValue = null;
    }
  }

  ngOnDestroy(): void {
    // Po wysłaniu do klienta plan przestaje być swobodnym szkicem — ciche zamknięcie zakładki
    // nie powinno nadpisywać decyzji klienta (przekreślone pozycje, wyczyszczona cena niestandardowa).
    // Świadoma zmiana planu po tym momencie idzie przez jawny przycisk "Wyślij do klienta".
    // Zakładka jest renderowana od razu razem z modalem (widok desktopowy), więc zapisujemy tylko
    // wtedy, gdy serwis faktycznie coś zmienił — inaczej każde otwarcie zlecenia tworzyłoby pusty szkic.
    const isEditableDraft =
      this.planStatus === null || this.planStatus === 'DRAFT';
    const changed =
      JSON.stringify(this.buildRequest()) !== this.baselineRequest;
    if (!this.isLoading && !this.loadError && isEditableDraft && changed) {
      this.calendarService
        .saveRepairPlan(this.serviceId, this.order.id, this.buildRequest())
        .subscribe();
    }
  }

  private buildRequest(): SaveRepairPlanRequest {
    return {
      packageId: this.expressPlan ? null : (this.selectedPackage?.id ?? null),
      packagePriceSnapshot:
        !this.expressPlan && this.selectedPackage
          ? (this.packagePriceOverride ?? this.selectedPackage.price)
          : null,
      items: this.allLineItems.map((item) => ({
        name: item.name,
        price: item.price,
        type: item.type,
        partCatalogItemId: item.partCatalogItemId,
        pricelistItemId: item.pricelistItemId,
      })),
      customTotal: this.customTotalEnabled
        ? (this.customTotalValue ?? null)
        : null,
      notes: this.notes || null,
    };
  }

  printPlan(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const win = window.open('', '_blank', 'width=820,height=700');
    if (!win) return;
    win.document.write(this.buildPrintHtml());
    win.document.close();
    win.focus();
    win.print();
  }

  private esc(text: string | null | undefined): string {
    return (text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  private buildPrintHtml(): string {
    const packageRows = this.expressPlan
      ? this.buildExpressScopeRows()
      : this.selectedPackage
        ? this.buildPackageRows(this.selectedPackage, this.packageCost)
        : '';

    const itemRows =
      this.buildItemGroupRows('Usługi', this.serviceItems) +
      this.buildItemGroupRows('Części', this.partItems);

    const totalCell = this.customTotalEnabled
      ? `<del>${this.calculatedTotal.toFixed(2)} zł</del>&ensp;<strong>${(this.customTotalValue ?? 0).toFixed(2)} zł</strong>`
      : `<strong>${this.calculatedTotal.toFixed(2)} zł</strong>`;

    const notesHtml = this.notes
      ? `<div class="notes">
           <h2>Uwagi</h2>
           <p>${this.esc(this.notes).replace(/\n/g, '<br>')}</p>
         </div>`
      : '';

    const bikeInfo = [
      this.esc(this.order.bicycleBrand),
      this.esc(this.order.bicycleModel),
      this.order.bicycleType ? `(${this.esc(this.order.bicycleType)})` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const printedAt = new Date().toLocaleString('pl-PL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    return `<!DOCTYPE html>
<html lang="pl">
<head>
  <meta charset="UTF-8">
  <title>Plan naprawy – Zlecenie #${this.order.id}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #111; padding: 32px 40px; }

    .meta { color: #444; font-size: 12px; line-height: 1.6; margin-bottom: 20px; }
    .meta span { margin-right: 24px; }

    h2 { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
         color: #666; margin: 20px 0 6px; padding-bottom: 4px; border-bottom: 1px solid #ddd; }

    table { width: 100%; border-collapse: collapse; }
    tr { border-bottom: 1px solid #ececec; }
    tr:last-child { border-bottom: none; }
    td { padding: 6px 8px; vertical-align: middle; line-height: 1.3; }
    .cb-cell { width: 34px; }
    .cb { display: inline-block; width: 15px; height: 15px; border: 1.5px solid #333; border-radius: 2px; }
    .price { width: 100px; text-align: right; font-weight: 600; white-space: nowrap; }
    .price-empty { width: 100px; }

    .pkg-header td { background: #f5f5f5; font-weight: 700; padding: 7px 8px; }
    .pkg-item td { padding: 5px 8px 5px 28px; color: #333; font-size: 11px; }
    .pkg-item .cb-cell { padding-left: 18px; }

    .item-group-header td { padding: 8px 8px 3px; font-size: 10px; font-weight: 700;
                             text-transform: uppercase; letter-spacing: 0.05em; color: #888;
                             border-bottom: none; }

    .badge { display: inline-block; font-size: 9px; background: #e8f5e9; color: #2e7d32;
             border-radius: 3px; padding: 1px 5px; margin-left: 6px; font-weight: 700;
             vertical-align: middle; }

    .total-row td { padding-top: 12px; font-size: 14px; border-top: 2px solid #333; }
    del { color: #aaa; font-weight: 400; }

    .notes { margin-top: 20px; }
    .notes p { margin-top: 6px; line-height: 1.5; padding: 8px 12px;
               border: 1px dashed #ccc; border-radius: 3px; color: #333; }

    .footer { margin-top: 36px; padding-top: 8px; border-top: 1px solid #ddd;
              font-size: 10px; color: #999; display: flex; justify-content: space-between; }

    @media print {
      body { padding: 16px 24px; }
      @page { margin: 1.2cm; }
    }
  </style>
</head>
<body>
  <div class="meta">
    <span><strong>Klient:</strong> ${this.esc(this.order.clientName)}</span>
    <span><strong>Rower:</strong> ${bikeInfo}</span>
  </div>

  <h2>Do wykonania</h2>
  <table>
    ${packageRows}
    ${itemRows}
    ${
      this.selectedPackage || this.expressPlan || this.lineItemsCount > 0
        ? `
    <tr class="total-row">
      <td></td>
      <td>${this.expressPlan ? 'Dodatkowe prace (poza pakietem)' : 'Łączny koszt'}</td>
      <td class="price">${totalCell}</td>
    </tr>`
        : '<tr><td colspan="3" style="color:#999;padding:10px 8px">Brak pozycji</td></tr>'
    }
  </table>

  ${notesHtml}

  <div class="footer">
    <span>CycloPick &mdash; plan naprawy #${this.order.id}</span>
    <span>Wydrukowano: ${printedAt}</span>
  </div>

  <script>window.onafterprint = function() { window.close(); };<\/script>
</body>
</html>`;
  }

  private buildItemGroupRows(
    groupLabel: string,
    items: RepairPlanLineItem[],
  ): string {
    if (items.length === 0) return '';
    const headerRow = `
      <tr class="item-group-header">
        <td></td>
        <td>${this.esc(groupLabel)}</td>
        <td class="price-empty"></td>
      </tr>`;
    const rows = items
      .map(
        (item) => `
      <tr>
        <td class="cb-cell"><span class="cb"></span></td>
        <td>${this.esc(item.name)}</td>
        <td class="price">${item.price.toFixed(2)} zł</td>
      </tr>`,
      )
      .join('');
    return headerRow + rows;
  }

  /** Wydruk zakresu pakietu ekspresowego — bez ceny, bo pakiet jest już opłacony przez klienta. */
  private buildExpressScopeRows(): string {
    const headerRow = `
      <tr class="pkg-header">
        <td class="cb-cell"><span class="cb"></span></td>
        <td>${this.esc(this.expressPackageName ?? 'Pakiet ekspresowy')}<span class="badge">pakiet opłacony</span></td>
        <td class="price-empty"></td>
      </tr>`;
    const subRows = this.expressScopeLines
      .map(
        (line) => `
      <tr class="pkg-item">
        <td class="cb-cell"><span class="cb"></span></td>
        <td>${this.esc(line)}</td>
        <td class="price-empty"></td>
      </tr>`,
      )
      .join('');
    return headerRow + subRows;
  }

  private buildPackageRows(
    pkg: ServicePackageDto,
    effectivePrice: number,
  ): string {
    const descItems = (pkg.description ?? '')
      .split('\n')
      .map((line) => line.replace(/^[-–•]\s*/, '').trim())
      .filter((line) => line.length > 0);

    const headerRow = `
      <tr class="pkg-header">
        <td class="cb-cell"><span class="cb"></span></td>
        <td>${this.esc(pkg.displayName)}<span class="badge">pakiet</span></td>
        <td class="price">${effectivePrice.toFixed(2)} zł</td>
      </tr>`;

    const subRows = descItems
      .map(
        (line) => `
      <tr class="pkg-item">
        <td class="cb-cell"><span class="cb"></span></td>
        <td>${this.esc(line)}</td>
        <td class="price-empty"></td>
      </tr>`,
      )
      .join('');

    return headerRow + subRows;
  }

  /** Odświeża status i dane o dopłacie (po wysłaniu planu ekspresowego) bez ruszania edytowanych pozycji. */
  private reloadPlanState(): void {
    this.calendarService
      .getRepairPlan(this.serviceId, this.order.id)
      .subscribe({
        next: (plan) => {
          if (!plan) return;
          this.planStatus = plan.status;
          this.planRequiresConfirmation = plan.requiresConfirmation;
          this.planAcceptedTotal = plan.acceptedTotal ?? 0;
          this.planAmountPaid = plan.amountPaid ?? 0;
          this.planAmountDue = plan.amountDue ?? 0;
          this.savedAt = new Date(plan.updatedAt);
          this.baselineRequest = JSON.stringify(this.buildRequest());
        },
        error: () => {
          /* status odświeży się przy ponownym otwarciu zlecenia */
        },
      });
  }

  sendToClient(): void {
    if (this.isSaving || this.isSending) return;
    this.isSaving = true;
    this.calendarService
      .saveRepairPlan(this.serviceId, this.order.id, this.buildRequest())
      .subscribe({
        next: () => {
          this.isSaving = false;
          if (this.expressPlan) {
            // plan ekspresowy z dodatkami zawsze wymaga potwierdzenia i opłacenia przez klienta (backend wymusza), bez dodatków jest informacyjny
            this.onConfirmSend(this.finalTotal > 0);
          } else {
            this.showSendPopup = true;
          }
        },
        error: () => {
          this.isSaving = false;
          this.notificationService.error(
            'Nie udało się zapisać planu naprawy. Spróbuj ponownie.',
          );
        },
      });
  }

  onConfirmSend(requiresConfirmation: boolean): void {
    this.showSendPopup = false;
    this.isSending = true;
    this.calendarService
      .sendRepairPlan(this.serviceId, this.order.id, { requiresConfirmation })
      .subscribe({
        next: () => {
          this.isSending = false;
          this.notificationService.success(
            requiresConfirmation
              ? 'Plan naprawy wysłany. Oczekiwanie na potwierdzenie klienta.'
              : 'Plan naprawy wysłany do klienta.',
          );
          if (this.expressPlan) {
            this.reloadPlanState();
          }
        },
        error: (err) => {
          this.isSending = false;
          const msg: string | undefined = err?.error?.message;
          this.notificationService.error(
            msg ?? 'Nie udało się wysłać planu naprawy.',
          );
        },
      });
  }
}
