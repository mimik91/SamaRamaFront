/**
 * Modele dla kalendarza serwisu rowerowego
 */

// ============================================
// TYPY WIDOKU I TRYBU
// ============================================

export type CalendarViewMode = 'day' | 'week' | 'month';
export type CalendarMode = 'SIMPLE' | 'ADVANCED';

// ============================================
// KONFIGURACJA KALENDARZA
// ============================================

export interface CalendarConfig {
  id: number;
  viewMode: CalendarMode;
  viewModeDisplayName?: string;
  maxBikesPerDay: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CalendarConfigResponse {
  config: CalendarConfig;
  message?: string;
}

// ============================================
// SERWISANCI
// ============================================

export interface Technician {
  id: number;
  nickname: string;
  isActive: boolean;
  displayOrder: number;
  createdAt?: string;
}

export interface CreateTechnicianDto {
  nickname: string;
}

export interface UpdateTechnicianDto {
  nickname?: string;
  isActive?: boolean;
}

// ============================================
// STATUSY ZLECEN
// ============================================

export type CalendarOrderStatus =
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'WAITING_FOR_BIKE'
  | 'IN_QUEUE'
  | 'IN_PROGRESS'
  | 'WAITING_FOR_PARTS'
  | 'AWAITING_CLIENT_DECISION'
  | 'AWAITING_CLIENT_DATE_CONFIRMATION'
  | 'READY_FOR_PICKUP'
  | 'COMPLETED';

export interface OrderStatusConfig {
  value: CalendarOrderStatus;
  i18nKey: string;
  cssVar: string;        // CSS variable name from colors.css
  fallbackColor: string; // Fallback hex color
}

/**
 * Konfiguracja statusow zlecen
 * Kolory sa zdefiniowane jako zmienne CSS z colors.css
 * Etykiety sa kluczami i18n do tlumaczenia
 */
export const CALENDAR_ORDER_STATUSES: OrderStatusConfig[] = [
  {
    value: 'PENDING_CONFIRMATION',
    i18nKey: 'service_calendar.statuses.pending_confirmation',
    cssVar: '--color-navy',
    fallbackColor: '#1B3A5E'
  },
  {
    value: 'AWAITING_CLIENT_DATE_CONFIRMATION',
    i18nKey: 'service_calendar.statuses.awaiting_client_date_confirmation',
    cssVar: '--color-slate-400',
    fallbackColor: '#94a3b8'
  },
  {
    value: 'CONFIRMED',
    i18nKey: 'service_calendar.statuses.confirmed',
    cssVar: '--color-info',
    fallbackColor: '#4299e1'
  },
  {
    value: 'WAITING_FOR_BIKE',
    i18nKey: 'service_calendar.statuses.waiting_for_bike',
    cssVar: '--color-blue-200',
    fallbackColor: '#bfdbfe'
  },
  {
    value: 'IN_QUEUE',
    i18nKey: 'service_calendar.statuses.in_queue',
    cssVar: '--color-teal-400',
    fallbackColor: '#4DD0E1'
  },
  {
    value: 'IN_PROGRESS',
    i18nKey: 'service_calendar.statuses.in_progress',
    cssVar: '--status-in-progress',
    fallbackColor: '#A5D6A7'
  },
  {
    value: 'WAITING_FOR_PARTS',
    i18nKey: 'service_calendar.statuses.waiting_for_parts',
    cssVar: '--status-waiting-parts',
    fallbackColor: '#FFD54F'
  },
  {
    value: 'AWAITING_CLIENT_DECISION',
    i18nKey: 'service_calendar.statuses.awaiting_client_decision',
    cssVar: '--status-awaiting-decision',
    fallbackColor: '#FF8A65'
  },
  {
    value: 'READY_FOR_PICKUP',
    i18nKey: 'service_calendar.statuses.ready_for_pickup',
    cssVar: '--status-ready',
    fallbackColor: '#4CAF50'
  },
  {
    value: 'COMPLETED',
    i18nKey: 'service_calendar.statuses.completed',
    cssVar: '--status-completed',
    fallbackColor: '#2E7D32'
  },
  {
    value: 'REJECTED',
    i18nKey: 'service_calendar.statuses.rejected',
    cssVar: '--status-rejected',
    fallbackColor: '#94A3B8'
  },
  {
    value: 'CANCELLED',
    i18nKey: 'service_calendar.statuses.cancelled',
    cssVar: '--status-cancelled',
    fallbackColor: '#CBD5E1'
  }
];

export function getStatusConfig(status: CalendarOrderStatus): OrderStatusConfig | undefined {
  return CALENDAR_ORDER_STATUSES.find(s => s.value === status);
}

/**
 * Mapa dozwolonych przejsc miedzy statusami
 * Zgodna z logiką backendowa isValidStatusTransition
 * UWAGA: CONFIRMED jest pomijany w UI - przejscie idzie bezposrednio do WAITING_FOR_BIKE
 */
export const STATUS_TRANSITIONS: Record<CalendarOrderStatus, CalendarOrderStatus[]> = {
  'PENDING_CONFIRMATION': ['CONFIRMED', 'WAITING_FOR_BIKE', 'REJECTED', 'CANCELLED'],
  'AWAITING_CLIENT_DATE_CONFIRMATION': ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  'CONFIRMED': ['WAITING_FOR_BIKE', 'CANCELLED'],
  'WAITING_FOR_BIKE': ['IN_QUEUE', 'CANCELLED'],
  'IN_QUEUE': ['IN_PROGRESS', 'CANCELLED'],
  'IN_PROGRESS': ['IN_QUEUE', 'WAITING_FOR_PARTS', 'AWAITING_CLIENT_DECISION', 'READY_FOR_PICKUP', 'CANCELLED'],
  'WAITING_FOR_PARTS': ['IN_PROGRESS', 'AWAITING_CLIENT_DECISION', 'READY_FOR_PICKUP', 'CANCELLED'],
  'AWAITING_CLIENT_DECISION': ['IN_PROGRESS', 'WAITING_FOR_PARTS', 'READY_FOR_PICKUP', 'CANCELLED'],
  'READY_FOR_PICKUP': ['COMPLETED', 'IN_PROGRESS'],
  'COMPLETED': [],
  'REJECTED': [],
  'CANCELLED': []
};

/**
 * Zwraca dostepne statusy do ktorych mozna przejsc z danego statusu
 * @param currentStatus - aktualny status zlecenia
 * @returns tablica konfiguracji dostepnych statusow (wlacznie z aktualnym)
 */
export function getAvailableStatusTransitions(currentStatus: CalendarOrderStatus): OrderStatusConfig[] {
  const allowedStatuses = STATUS_TRANSITIONS[currentStatus] || [];

  // Zwroc aktualny status + dozwolone przejscia
  return CALENDAR_ORDER_STATUSES.filter(
    s => s.value === currentStatus || allowedStatuses.includes(s.value)
  );
}

/**
 * Zwraca kolor statusu (wartosc zmiennej CSS lub fallback)
 */
export function getStatusColor(status: CalendarOrderStatus): string {
  const config = getStatusConfig(status);
  if (!config) return '#9e9e9e';

  // Sprobuj pobrac wartosc zmiennej CSS
  if (typeof document !== 'undefined') {
    const cssValue = getComputedStyle(document.documentElement)
      .getPropertyValue(config.cssVar)
      .trim();
    if (cssValue) return cssValue;
  }

  return config.fallbackColor;
}

/**
 * Zwraca klucz i18n dla statusu
 */
export function getStatusI18nKey(status: CalendarOrderStatus): string {
  return getStatusConfig(status)?.i18nKey || `service_calendar.statuses.${status.toLowerCase()}`;
}

/**
 * Priorytet wyświetlania zleceń w kolumnie dnia (niższy = wyżej na liście)
 * IN_PROGRESS na górze, COMPLETED/REJECTED/CANCELLED na dole
 */
const STATUS_DISPLAY_PRIORITY: Record<CalendarOrderStatus, number> = {
  'PENDING_CONFIRMATION':             0,
  'IN_PROGRESS':                      1,
  'IN_QUEUE':                         2,
  'WAITING_FOR_PARTS':                3,
  'AWAITING_CLIENT_DECISION':         4,
  'READY_FOR_PICKUP':                 5,
  'WAITING_FOR_BIKE':                 6,
  'CONFIRMED':                        7,
  'AWAITING_CLIENT_DATE_CONFIRMATION':8,
  'COMPLETED':                        9,
  'REJECTED':                         10,
  'CANCELLED':                        11,
};

function timeToMinutes(time: string | undefined): number {
  if (!time) return 9999;
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

const SCHEDULE_STATUSES = new Set<CalendarOrderStatus>(['WAITING_FOR_BIKE', 'CONFIRMED']);

export const STATUSES_EXCLUDED_FROM_LIMIT = new Set<CalendarOrderStatus>([
  'CANCELLED', 'REJECTED', 'COMPLETED'
]);

export function countBikesForLimit(orders: CalendarOrder[]): number {
  return orders.filter(o => !STATUSES_EXCLUDED_FROM_LIMIT.has(o.status)).length;
}

export function sortOrdersByStatus(orders: CalendarOrder[]): CalendarOrder[] {
  return [...orders].sort((a, b) => {
    const aIsSchedule = SCHEDULE_STATUSES.has(a.status);
    const bIsSchedule = SCHEDULE_STATUSES.has(b.status);

    // Jeśli oba są w grupie "harmonogramowej" — sortuj po godzinie, potem statusie, potem id
    if (aIsSchedule && bIsSchedule) {
      const ta = timeToMinutes(a.plannedTime);
      const tb = timeToMinutes(b.plannedTime);
      if (ta !== tb) return ta - tb;
      const pa = STATUS_DISPLAY_PRIORITY[a.status] ?? 99;
      const pb = STATUS_DISPLAY_PRIORITY[b.status] ?? 99;
      if (pa !== pb) return pa - pb;
      return a.id - b.id;
    }

    // Standardowe sortowanie po priorytecie statusu
    const pa = STATUS_DISPLAY_PRIORITY[a.status] ?? 99;
    const pb = STATUS_DISPLAY_PRIORITY[b.status] ?? 99;
    if (pa !== pb) return pa - pb;
    return a.id - b.id;
  });
}

// ============================================
// ZDJECIA ZLECENIA
// ============================================

export type ImageUploader = 'SERVICE' | 'CLIENT';

export interface OrderImage {
  id: string;
  orderId: number;
  url: string;
  thumbnailUrl?: string;
  uploadedBy: ImageUploader;
  uploadedAt: string;
}

// ============================================
// ZLECENIE SERWISOWE
// ============================================

/**
 * Zlecenie serwisowe - plaska struktura zgodna z backendem
 */
export interface CalendarOrder {
  id: number;

  // Dane klienta (plaska struktura z backendu)
  clientId?: number;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;

  // Dane roweru (plaska struktura z backendu)
  bicycleId?: number;
  bicycleBrand: string;
  bicycleModel?: string;
  bicycleFrameNumber?: string;
  bicycleType?: string;
  bicycleFrameMaterial?: string;
  /** Tymczasowy (podpisany) adres głównego zdjęcia roweru. */
  bicyclePhotoUrl?: string;

  // Dane zlecenia
  plannedDate: string; // YYYY-MM-DD
  plannedTime?: string; // HH:mm
  status: CalendarOrderStatus;
  statusDisplayName?: string;
  description?: string;
  /** Ten sam opis zlecenia co `description` — backend wysyła oba pola */
  orderNotes?: string;
  serviceNotes?: string;
  maintenanceAdvice?: string;
  recommendedRepairs?: string;

  // Serwisant
  assignedTechnicianId?: number | null;
  assignedTechnicianNickname?: string;

  // Zdjecia (opcjonalne - ladowane osobno)
  images?: OrderImage[];

  // Liczba nieprzeczytanych wiadomości od klienta (odznaka w kanbanie)
  unreadMessageCount?: number;

  // Status potwierdzenia planu naprawy — obecne tylko gdy plan wymaga potwierdzenia i został wysłany
  repairPlanStatus?: 'SENT_TO_CLIENT' | 'ACCEPTED' | 'REJECTED';

  // Zlecenie ma już przypisany transport (powiązany lub oczekujący na zgodę klienta)
  hasTransport?: boolean;

  // Data pierwotnego przyjęcia (YYYY-MM-DD) — do licznika "dni w serwisie"
  serviceStartDate?: string | null;

  // Kwota z planu naprawy; priceConfirmed = klient potwierdził plan (lub plan nie wymaga potwierdzenia)
  estimatedPrice?: number | null;
  priceConfirmed?: boolean;

  // Metadane
  createdAt?: string;
  updatedAt?: string;
}

// ============================================
// ETAPY ZLECENIA (widok kalendarza dnia i statusów)
// ============================================

export type OrderStage = 'RESPOND' | 'IN_PROGRESS' | 'IN_QUEUE' | 'ON_HOLD' | 'WAITING_BIKE' | 'READY';

export const ORDER_STAGES: { id: OrderStage; label: string; colorVar: string }[] = [
  { id: 'RESPOND',      label: 'Do odpowiedzi', colorVar: '--color-accent-orange' },
  { id: 'IN_PROGRESS',  label: 'W trakcie',     colorVar: '--color-success' },
  { id: 'IN_QUEUE',     label: 'W kolejce',     colorVar: '--color-teal-400' },
  { id: 'ON_HOLD',      label: 'Wstrzymane',    colorVar: '--color-warning' },
  { id: 'WAITING_BIKE', label: 'Czeka na rower', colorVar: '--status-waiting-bike' },
  { id: 'READY',        label: 'Gotowe',        colorVar: '--color-primary' }
];

/** Zwraca etap dla statusu zlecenia; null dla statusów nieaktywnych (zakończone, anulowane...) */
export function getOrderStage(status: CalendarOrderStatus): OrderStage | null {
  switch (status) {
    case 'PENDING_CONFIRMATION':
    case 'AWAITING_CLIENT_DATE_CONFIRMATION': return 'RESPOND';
    case 'IN_PROGRESS': return 'IN_PROGRESS';
    case 'IN_QUEUE': return 'IN_QUEUE';
    case 'WAITING_FOR_PARTS':
    case 'AWAITING_CLIENT_DECISION': return 'ON_HOLD';
    case 'CONFIRMED':
    case 'WAITING_FOR_BIKE': return 'WAITING_BIKE';
    case 'READY_FOR_PICKUP': return 'READY';
    default: return null;
  }
}

/** Liczba pełnych dni od daty (YYYY-MM-DD) do dziś; null gdy brak daty */
export function daysSince(date?: string | null, today: Date = new Date()): number | null {
  if (!date) return null;
  const start = new Date(date.substring(0, 10) + 'T00:00:00');
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86400000));
}

// ============================================
// TRANSPORT ZWROTNY
// ============================================

export interface ReturnTransportInfo {
  id?: number;
  deliveryStreet: string;
  deliveryBuilding: string;
  deliveryApartment?: string;
  transportNotes?: string;
  status?: string;
  createdAt?: string;
}

// ============================================
// WYSZUKIWANIE KLIENTA
// ============================================

export interface ClientLookupResult {
  id: number;
  firstName: string;
  lastName?: string;
  isRegistered: boolean;
  email?: string;
  phone?: string;
}

export interface ClientBike {
  id: number;
  brand: string;
  model: string;
}

/**
 * Dane jednego roweru w zleceniu
 */
export interface BikeInOrderDto {
  existingBicycleId?: number;
  brand?: string;
  model?: string;
  type?: string;
  frameNumber?: string;
  stolenCheckVerified?: boolean;
}

/**
 * DTO do tworzenia zlecenia - endpoint przyjmuje listę rowerów
 */
export interface CreateCalendarOrderDto {
  // Dane klienta - istniejący (zarejestrowany lub z historii)
  clientId?: number;

  // Dane klienta - nowy
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;

  // Lista rowerów
  bicycles: BikeInOrderDto[];

  // Dane zlecenia
  plannedDate: string; // YYYY-MM-DD
  plannedTime?: string; // HH:mm
  description?: string;
  assignedTechnicianId?: number;
  initialStatus?: CalendarOrderStatus;
}

export interface UpdateCalendarOrderDto {
  plannedDate?: string;
  plannedTime?: string | null;
  description?: string;
  serviceNotes?: string;
  maintenanceAdvice?: string;
  recommendedRepairs?: string;
  assignedTechnicianId?: number | null;
  // Dane klienta - istniejący
  clientId?: number;
  // Dane roweru - istniejący
  existingBicycleId?: number;
  // Dane roweru
  brand?: string;
  model?: string;
  frameNumber?: string;
  stolenCheckVerified?: boolean;
  type?: string;
  frameMaterial?: string;
  // Dane klienta
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
}

export function getOrderClientKey(order: CalendarOrder): string {
  return order.clientEmail || order.clientPhone || order.clientName || String(order.id);
}

export interface OrderSearchFilter {
  firstName: string;
  lastName: string;
  bikeBrand: string;
  bikeModel: string;
  email: string;
  phone: string;
}

export const EMPTY_ORDER_SEARCH_FILTER: OrderSearchFilter = {
  firstName: '', lastName: '', bikeBrand: '', bikeModel: '', email: '', phone: ''
};

export function matchesOrderFilter(order: CalendarOrder, f: OrderSearchFilter): boolean {
  const name = (order.clientName ?? '').toLowerCase();
  const parts = name.split(' ');
  const first = parts[0] ?? '';
  const last = parts.length > 1 ? parts.slice(1).join(' ') : name;
  if (f.firstName && !first.includes(f.firstName.toLowerCase())) return false;
  if (f.lastName && !last.includes(f.lastName.toLowerCase())) return false;
  if (f.bikeBrand && !(order.bicycleBrand ?? '').toLowerCase().includes(f.bikeBrand.toLowerCase())) return false;
  if (f.bikeModel && !(order.bicycleModel ?? '').toLowerCase().includes(f.bikeModel.toLowerCase())) return false;
  if (f.email && !(order.clientEmail ?? '').toLowerCase().includes(f.email.toLowerCase())) return false;
  if (f.phone && !(order.clientPhone ?? '').includes(f.phone)) return false;
  return true;
}

export function hasActiveFilter(f: OrderSearchFilter): boolean {
  return Object.values(f).some(v => v !== '');
}


export interface ServiceNotificationConfig {
  emailTextPickup?: string;
  smsTextPickup?: string;
  contentTemplatesPickup?: Record<string, string>;
  emailTextReturn?: string;
  smsTextReturn?: string;
  contentTemplatesReturn?: Record<string, string>;
}

// ============================================
// DANE WIDOKOW KALENDARZA
// ============================================

export interface CalendarDayData {
  date: string;
  orders: CalendarOrder[];
  bikesCount: number;
  maxBikesPerDay: number;
  // Dla trybu zaawansowanego - zlecenia pogrupowane po serwisantach
  technicianOrders?: Record<number, CalendarOrder[]>;
  // Zlecenia nieprzypisane do serwisanta
  unassignedOrders?: CalendarOrder[];
}

export interface CalendarWeekData {
  startDate: string;
  endDate: string;
  viewMode: CalendarMode;
  maxBikesPerDay: number;
  technicians: Technician[];
  ordersByDay: Record<string, CalendarOrder[]>;
}

// ============================================
// STAN LADOWANIA
// ============================================

export interface CalendarLoadingState {
  isLoadingConfig: boolean;
  isLoadingTechnicians: boolean;
  isLoadingOrders: boolean;
  isSaving: boolean;
  isUploadingImage: boolean;
}

export const DEFAULT_CALENDAR_LOADING_STATE: CalendarLoadingState = {
  isLoadingConfig: false,
  isLoadingTechnicians: false,
  isLoadingOrders: false,
  isSaving: false,
  isUploadingImage: false
};

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Formatuje date do formatu YYYY-MM-DD
 */
export function formatCalendarDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parsuje date z formatu YYYY-MM-DD
 */
export function parseCalendarDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Zwraca poczatek tygodnia (poniedzialek)
 */
export function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Zwraca poczatek siatki miesięcznej (poniedziałek tygodnia zawierającego 1. dzień miesiąca)
 */
export function getMonthGridStart(date: Date): Date {
  const firstOfMonth = new Date(date.getFullYear(), date.getMonth(), 1);
  return getWeekStart(firstOfMonth);
}

/**
 * Zwraca koniec tygodnia (niedziela)
 */
export function getWeekEnd(date: Date): Date {
  const start = getWeekStart(date);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return end;
}

/**
 * Zwraca tablice dat dla tygodnia
 */
export function getWeekDates(date: Date): Date[] {
  const start = getWeekStart(date);
  const dates: Date[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    dates.push(d);
  }
  return dates;
}

/**
 * Zwraca nazwe dnia tygodnia (klucz i18n)
 */
export function getDayNameKey(dayIndex: number, short: boolean = false): string {
  const prefix = short ? 'service_calendar.days_short' : 'service_calendar.days';
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  return `${prefix}.${days[dayIndex]}`;
}

/**
 * Zwraca nazwe miesiaca (klucz i18n)
 */
export function getMonthNameKey(month: number, short: boolean = false): string {
  const prefix = short ? 'service_calendar.months_short' : 'service_calendar.months';
  const months = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ];
  return `${prefix}.${months[month]}`;
}

/**
 * Sprawdza czy dwie daty sa tym samym dniem
 */
export function isSameDay(date1: Date, date2: Date): boolean {
  return date1.getFullYear() === date2.getFullYear() &&
         date1.getMonth() === date2.getMonth() &&
         date1.getDate() === date2.getDate();
}

/**
 * Sprawdza czy data to dzisiaj
 */
export function isToday(date: Date): boolean {
  return isSameDay(date, new Date());
}

/** Wartość filtra serwisanta oznaczająca zlecenia bez przypisanego serwisanta */
export const UNASSIGNED_TECHNICIAN_FILTER = -1;

export function matchesTechnicianFilter(order: CalendarOrder, filterId: number | null): boolean {
  if (filterId === null) return true;
  if (filterId === UNASSIGNED_TECHNICIAN_FILTER) return !order.assignedTechnicianId;
  return order.assignedTechnicianId === filterId;
}
