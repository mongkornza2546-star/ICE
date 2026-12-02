import { withDeadline } from './offline/runtime/network';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarBlank, CaretDown, CheckCircle, Printer, WarningCircle } from '@phosphor-icons/react';
import { supabase } from './lib/supabase';
import type {
  DeliveryFinancialResult,
  DeliveryPosContext,
  DeliveryRound,
  CasualTransactionContext,
  CasualTransactionKind,
  CasualTransactionResult,
  EmployeeStockState,
  FinancialPaymentResult,
  ImmediateSaleResult,
  IceTypeOption,
  PaymentMethod,
  PaymentTerm,
  CollectionFocusRequest,
  CollectionCloseResult,
  CollectionOutstandingSummary,
  ShopCard,
  ShopCardHistoryEntry,
  ShopCardTankRental,
  ShopRoundStatus,
} from './types/app';
import { EmployeeState } from './features/employee-delivery/EmployeeState';
import { EmployeeStockTransferSection } from './features/employee-delivery/EmployeeStockTransferSection';
import { EmployeeShopPicker } from './features/employee-delivery/EmployeeShopPicker';
import { EmployeeShopTaskChoice } from './features/employee-delivery/EmployeeShopTaskChoice';
import { shopOutstandingKey } from './features/employee-delivery/utils';
import { DailyCreditAcknowledgementPanel } from './features/financial-operations/components/DailyCreditAcknowledgementPanel';
import { EmployeeBillingStatementsPanel, type BillingAccount } from './features/financial-operations/components/EmployeeBillingStatementsPanel';
import { EmployeeCasualCustomerPage } from './features/employee-delivery/EmployeeCasualCustomerPage';
import { EmployeeDeliveryReview } from './features/employee-delivery/EmployeeDeliveryReview';
import { useEmployeeDeliveryData } from './features/employee-delivery/useEmployeeDeliveryData';
import { toBangkokDateString } from './lib/serviceDate';
import { deletePaymentEvidence, uploadPaymentEvidence } from './lib/paymentEvidence';
import { withAsyncPublicImageUrls, withPublicImageUrls } from './lib/publicImageUrls';
import {
  getHybridObjectUrls,
  getR2ObjectUrls,
  isR2Path,
  refreshR2CatalogObjectUrl,
} from './lib/r2Storage';
import { subscribeToDataChange } from './lib/dataChange';
import { getErrorMessage } from './lib/errorMessage';
import { loadCurrentCollectionQueue } from './lib/collectionQueue';
import { uiDateTimeFormat, translateUi, useLanguage } from './i18n';

export interface EmployeeDeliveryPayload {
  expectedVatRate?: number;
  expectedTotal?: number | null;
  destinationKind: NonNullable<ShopCard['destination_kind']>;
  roundStopId: string;
  items: Array<{ ice_type_id: string; quantity: number }>;
  status: Exclude<ShopRoundStatus, 'pending'>;
  note: string | null;
  clientRecordedAt: string;
  idempotencyKey: string;
  paymentTerm: PaymentTerm | null;
  approvalId?: string | null;
}

export interface EmployeeShopDirectoryEntry {
  shop_id: string;
  shop_code: string;
  shop_name: string;
  building_name: string;
  floor_or_zone: string | null;
}

export interface EmployeePaymentPayload {
  shopId: string;
  chargeId: string;
  paymentMethod: PaymentMethod;
  receivedAmount: number;
  allocatedAmount: number;
  referenceNumber: string | null;
  evidencePath: string | null;
  expectedOutstandingAmount: number;
  approvalId: string | null;
  idempotencyKey: string;
}

export interface EmployeeImmediateSalePayload {
  roundStopId: string;
  items: Array<{ ice_type_id: string; quantity: number }>;
  note: string | null;
  clientRecordedAt: string;
  paymentMethod: PaymentMethod;
  receivedAmount: number;
  referenceNumber: string | null;
  evidencePath: string | null;
  expectedTotal: number;
  idempotencyKey: string;
}

export interface EmployeeCasualTransactionPayload {
  saleBuildingId?: string;
  cashReceivedBy?: string | null;
  roundId: string;
  iceTypeId: string;
  quantity: number;
  transactionKind: CasualTransactionKind;
  saleAmount: number;
  paymentMethod: PaymentMethod | null;
  receivedAmount: number | null;
  referenceNumber: string | null;
  evidencePath: string | null;
  note: string | null;
  clientRecordedAt: string;
  idempotencyKey: string;
}

export interface EmployeeCasualVoidPayload {
  cashRefundedBy?: string | null;
  transactionId: string;
  reason: string;
  refundMethod: PaymentMethod | null;
  referenceNumber: string | null;
  evidencePath: string | null;
  idempotencyKey: string;
}

export interface EmployeeApprovalPayload {
  roundStopId: string;
  kind: 'credit_limit' | 'outstanding_balance';
  items: Array<{ ice_type_id: string; quantity: number }>;
  paymentTerm: PaymentTerm;
  requestedAmount: number;
  reason: string;
  chargeId?: string | null;
}

export interface EmployeeStockTransferPayload {
  roundId: string;
  items: Array<{ ice_type_id: string; quantity: number; fullBags?: number; halfBags?: number }>;
  idempotencyKey: string;
}

export interface EmployeeDeliveryGateway {
  offlineReady?: boolean;
  supportsProgressiveShopCardLoading?: boolean;
  loadReferenceData(serviceDate: string): Promise<{ rounds: DeliveryRound[]; iceTypes: IceTypeOption[] }>;
  loadShopDirectory?(): Promise<EmployeeShopDirectoryEntry[]>;
  loadShopCards(roundId: string, options?: {
    forceRefresh?: boolean;
    /** Set false to retain the capability TTL when only sales data changed. */
    refreshCapability?: boolean;
    onBaseCards?: (cards: ShopCard[]) => void;
  }): Promise<ShopCard[]>;
  loadCollectionOutstanding?(serviceDate: string): Promise<CollectionOutstandingSummary[]>;
  loadShopCreditEligibility?(shopId: string, serviceDate: string): Promise<boolean>;
  loadShopBillingAccount?(shopId: string): Promise<BillingAccount | null>;
  getEventCardsLoadError?(roundId: string): string | null;
  loadDeliveryPosContext?(roundStopId: string, options: {
    destinationKind: NonNullable<ShopCard['destination_kind']>;
    serviceDate?: string;
    forceRefresh?: boolean;
  }): Promise<DeliveryPosContext>;
  invalidateDeliveryPosContextCache?(roundStopId?: string): void;
  loadEmployeeStockState(roundId: string): Promise<EmployeeStockState>;
  recordEmployeeStockTransfer(payload: EmployeeStockTransferPayload): Promise<EmployeeStockState>;
  recordEmployeeStockReturn(payload: EmployeeStockTransferPayload): Promise<EmployeeStockState>;
  recordEmployeeStockDamage(payload: EmployeeStockTransferPayload): Promise<EmployeeStockState>;
  recordDelivery(payload: EmployeeDeliveryPayload): Promise<DeliveryFinancialResult | void>;
  recordPayment?(payload: EmployeePaymentPayload): Promise<FinancialPaymentResult>;
  recordImmediateSale?(payload: EmployeeImmediateSalePayload): Promise<ImmediateSaleResult>;
  loadCasualTransactionCapability?(): Promise<boolean>;
  loadCasualTransactionContext?(roundId: string): Promise<CasualTransactionContext>;
  recordCasualTransaction?(payload: EmployeeCasualTransactionPayload): Promise<CasualTransactionResult>;
  loadCasualReceiptSnapshot?(transactionId: string): Promise<import('./lib/salesDocumentPrint').StoredSalesDocument>;
  voidCasualTransaction?(payload: EmployeeCasualVoidPayload): Promise<CasualTransactionResult>;
  uploadPaymentEvidence?(file: File, idempotencyKey: string, options?: { onlineOnly: boolean }): Promise<string>;
  deletePaymentEvidence?(path: string, idempotencyKey: string): Promise<void>;
  requestFinancialApproval?(payload: EmployeeApprovalPayload): Promise<{
    id: string;
    status: 'pending' | 'approved' | 'rejected' | 'consumed';
  }>;
}

export interface EmployeeDeliveryDraftState {
  dirty: boolean;
  submitting: boolean;
}

interface EventDeliveryCapability {
  schema_version?: number;
  event_reads_enabled?: boolean;
  event_stops_enabled?: boolean;
  event_ice_delivery_enabled?: boolean;
}

interface EventDeliveryCardDto {
  today_tank_rentals?: ShopCardTankRental[];
  event_participation_id: string;
  event_job_id: string;
  round_stop_id: string | null;
  event_name: string;
  location: string;
  shop_id: string;
  shop_code: string;
  shop_name: string;
  booth_number: string | null;
  event_zone: string | null;
  landmark: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  is_operational: boolean;
  event_delivery_enabled?: boolean;
  stop_status: ShopRoundStatus;
  stop_note: string | null;
  today_history: Array<{
    delivery_event_id: string;
    can_cancel?: boolean;
    recorded_at: string;
    stop_status: Exclude<ShopRoundStatus, 'pending'>;
    note: string | null;
    items: Array<{ ice_type_id: string; quantity: number }>;
  }>;
  today_totals: Array<{ ice_type_id: string; quantity: number }>;
}

const POS_CONTEXT_TIMEOUT_MS = 15_000;
const POS_CONTEXT_CACHE_PREFIX = 'ice-employee-pos-context:v1';
const SHOP_CARDS_BURST_CACHE_MS = 5 * 1000;
const FOREGROUND_REFRESH_MIN_MS = 5 * 60 * 1000;
const EVENT_CAPABILITY_CACHE_MS = 60 * 1000;

function clearStoredPosContexts(roundStopId?: string) {
  try {
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index);
      if (!key?.startsWith(`${POS_CONTEXT_CACHE_PREFIX}:`)) continue;
      if (!roundStopId || key.endsWith(`:${roundStopId}`)) window.localStorage.removeItem(key);
    }
  } catch {
    // An unavailable cache must not block a server refresh.
  }
}

function singleFlight<T>(requests: Map<string, Promise<T>>, key: string, load: () => Promise<T>) {
  const existing = requests.get(key);
  if (existing) return existing;
  const request = load().finally(() => {
    if (requests.get(key) === request) requests.delete(key);
  });
  requests.set(key, request);
  return request;
}

async function withPublicIceTypeOptions(iceTypes: IceTypeOption[]): Promise<IceTypeOption[]> {
  const client = supabase;
  if (!client) return iceTypes;
  const bucket = client.storage.from('ice-type-images');
  return withAsyncPublicImageUrls(iceTypes, (paths) => getHybridObjectUrls(
    'ice-type-images', paths, async (supabasePaths) => supabasePaths.map((path) => ({
      path,
      signedUrl: bucket.getPublicUrl(path).data.publicUrl,
    })),
  ));
}

function formatEmployeeServiceDate(serviceDate: string) {
  return uiDateTimeFormat({
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }, 'th-TH-u-ca-gregory').format(new Date(`${serviceDate}T12:00:00+07:00`));
}

export function createSupabaseGateway(): EmployeeDeliveryGateway {
  const referenceRequests = new Map<string, Promise<{ rounds: DeliveryRound[]; iceTypes: IceTypeOption[] }>>();
  const shopCardGenerations = new Map<string, symbol>();
  const shopCardRequests = new Map<string, Promise<ShopCard[]>>();
  const shopImageRequests = new Map<string, ReturnType<typeof getR2ObjectUrls>>();
  const posContextRequests = new Map<string, Promise<DeliveryPosContext>>();
  const posContextControllers = new Map<string, AbortController>();
  const shopCardBurstCache = new Map<string, { cachedAt: number; cards: ShopCard[]; imagesResolved: boolean }>();
  const eventCardLoadErrors = new Map<string, string>();
  let destinationSyncCapabilityRequest: Promise<EventDeliveryCapability | null> | null = null;
  let eventCapabilityCachedAt: number | null = null;
  let supportsPosContextParts = false;

  const loadEventCapability = async () => {
    if (destinationSyncCapabilityRequest
      && eventCapabilityCachedAt !== null
      && Date.now() - eventCapabilityCachedAt >= EVENT_CAPABILITY_CACHE_MS) {
      destinationSyncCapabilityRequest = null;
      eventCapabilityCachedAt = null;
    }
    if (!destinationSyncCapabilityRequest) {
      destinationSyncCapabilityRequest = (async (): Promise<EventDeliveryCapability | null> => {
        try {
          if (!supabase) return null;
          const { data, error } = await withDeadline(() => supabase!.rpc('get_event_delivery_capability'));
          if (error) return null;
          return (data ?? null) as EventDeliveryCapability | null;
        } catch {
          return null;
        }
      })().then((capability) => {
        if (capability === null) {
          destinationSyncCapabilityRequest = null;
          eventCapabilityCachedAt = null;
        } else {
          eventCapabilityCachedAt = Date.now();
        }
        return capability;
      });
    }
    return destinationSyncCapabilityRequest;
  };

  const invalidatePosContextCache = (roundStopId?: string) => {
    // All shops draw from the same holding. A stock change invalidates reads
    // for every stop, including requests that have not returned yet.
    posContextRequests.clear();
    for (const controller of posContextControllers.values()) controller.abort();
    posContextControllers.clear();
    // Clean up snapshots written by older app versions. Live reads never use them.
    clearStoredPosContexts(roundStopId);
  };

  return {
    supportsProgressiveShopCardLoading: true,
    async loadShopDirectory() {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase
        .from('shops')
        .select('id, code, name, floor_or_zone, buildings(name)')
        .eq('status', 'active')
        .is('event_job_id', null)
        .order('code');
      if (error) throw error;
      return ((data ?? []) as unknown as Array<{
        id: string;
        code: string;
        name: string;
        floor_or_zone: string | null;
        buildings: { name: string } | { name: string }[] | null;
      }>).map((shop) => ({
        shop_id: shop.id,
        shop_code: shop.code,
        shop_name: shop.name,
        building_name: Array.isArray(shop.buildings)
          ? shop.buildings[0]?.name ?? ''
          : shop.buildings?.name ?? '',
        floor_or_zone: shop.floor_or_zone,
      }));
    },
    async loadReferenceData(serviceDate) {
      return singleFlight(referenceRequests, serviceDate, async () => {
        if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
        const [sessionResponse, iceTypesResponse] = await Promise.all([
          supabase.rpc('get_employee_active_session', { p_service_date: serviceDate }),
          supabase
            .from('ice_types')
            .select('id, code, name, unit, image_path, allowHalf:allow_half')
            .eq('is_active', true)
            .order('code'),
        ]);

        if (sessionResponse.error) throw sessionResponse.error;
        if (iceTypesResponse.error) throw iceTypesResponse.error;
        supportsPosContextParts = sessionResponse.data?.pos_context_parts_version === 1;
        return {
          rounds: (sessionResponse.data?.sessions ?? []) as DeliveryRound[],
          iceTypes: await withPublicIceTypeOptions((iceTypesResponse.data ?? []) as IceTypeOption[]),
        };
      });
    },
    async loadShopCards(roundId, options) {
      if (options?.forceRefresh) {
        shopCardRequests.delete(roundId);
        shopCardBurstCache.delete(roundId);
        if (options.refreshCapability !== false) {
          destinationSyncCapabilityRequest = null;
          eventCapabilityCachedAt = null;
        }
        eventCardLoadErrors.delete(roundId);
      }
      const cached = shopCardBurstCache.get(roundId);
      const freshCache = cached && Date.now() - cached.cachedAt < SHOP_CARDS_BURST_CACHE_MS ? cached : null;
      if (freshCache?.imagesResolved) return freshCache.cards;
      // Share only the data request. Slow photo signing must not hold up a later
      // post-save refresh or cause it to reuse shop data from before that save.
      const baseCards = freshCache?.cards ?? await singleFlight(shopCardRequests, roundId, () => withDeadline(async signal => {
        const generation = Symbol(); shopCardGenerations.set(roundId, generation);
        const client = supabase;
        if (!client) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
        const eventCapability = await loadEventCapability();
        const syncRpc = Number(eventCapability?.schema_version) >= 3
          ? 'sync_daily_round_destinations'
          : 'sync_daily_round_active_shops';
        const { error: syncError } = await client.rpc(syncRpc, {
          p_round_id: roundId,
        });
        if (syncError) throw syncError;
        const shouldLoadEventCards = Boolean(
          Number(eventCapability?.schema_version) >= 4
            && eventCapability?.event_reads_enabled
            && eventCapability.event_stops_enabled,
        );
        if (!shouldLoadEventCards) eventCardLoadErrors.delete(roundId);
        const [regularResponse, eventResponse] = await Promise.all([
          client.rpc('get_round_shop_cards_with_tank_history', {
            p_round_id: roundId,
            p_building_id: null,
          }),
          shouldLoadEventCards
            ? Promise.resolve(client.rpc('get_event_delivery_cards_with_tank_history', {
              p_round_id: roundId,
              p_event_job_id: null,
              p_search: null,
            })).catch((error: unknown) => ({ data: null, error }))
            : Promise.resolve({ data: null, error: null }),
        ]);
        if (regularResponse.error) throw regularResponse.error;
        if (eventResponse.error) {
          eventCardLoadErrors.set(
            roundId,
            getErrorMessage(eventResponse.error, 'โหลดร้านอีเว้นไม่สำเร็จ'),
          );
        } else {
          eventCardLoadErrors.delete(roundId);
        }
        const rawCards = (regularResponse.data ?? []) as Array<
          Omit<ShopCard, 'today_history'> & { today_history: ShopCardHistoryEntry[] | null }
        >;
        const shopImageBucket = client.storage.from('shop-images');
        const cardsWithBaseUrls = withPublicImageUrls(rawCards, (path) => (
          isR2Path(path) ? null : shopImageBucket.getPublicUrl(path).data.publicUrl
        ));
        const baseCards: ShopCard[] = cardsWithBaseUrls.map((card) => ({
          ...card,
          destination_kind: 'regular',
          image_url: card.image_url ?? null,
          today_history: Array.isArray(card.today_history) ? card.today_history : [],
        }));
        const eventCards = (((eventResponse.data as { cards?: EventDeliveryCardDto[] } | null)?.cards) ?? [])
          .filter((card) => Boolean(card.round_stop_id))
          .map((card, index): ShopCard => ({
            destination_kind: 'event',
            round_stop_id: card.round_stop_id!,
            shop_id: card.shop_id,
            shop_code: card.shop_code,
            shop_name: card.shop_name,
            building_id: card.event_job_id,
            building_name: card.event_name,
            floor_or_zone: card.event_zone ?? card.location,
            sequence_no: index + 1,
            image_path: null,
            image_url: null,
            payment_status: 'unknown',
            stop_status: card.stop_status,
            stop_note: card.stop_note,
            today_tank_rentals: card.today_tank_rentals ?? [],
            today_history: card.today_history.map((entry) => ({
              event_id: entry.delivery_event_id,
              can_cancel: entry.can_cancel ?? false,
              recorded_at: entry.recorded_at,
              round_name: card.event_name,
              recorded_by: '—',
              stop_status: entry.stop_status,
              note: entry.note,
              items: Object.fromEntries(entry.items.map((item) => [item.ice_type_id, item.quantity])),
            })),
            today_totals: Object.fromEntries(card.today_totals.map((item) => [item.ice_type_id, item.quantity])),
            event_job_id: card.event_job_id,
            event_participation_id: card.event_participation_id,
            event_name: card.event_name,
            event_location: card.location,
            booth_number: card.booth_number,
            event_zone: card.event_zone,
            landmark: card.landmark,
            contact_name: card.contact_name,
            contact_phone: card.contact_phone,
            is_operational: card.is_operational,
            event_delivery_enabled: Number(eventCapability?.schema_version) >= 7
              && Boolean(card.event_delivery_enabled),
          }));
        const destinationCards = [...baseCards, ...eventCards];
        if (!signal.aborted && shopCardGenerations.get(roundId) === generation) shopCardBurstCache.set(roundId, { cachedAt: Date.now(), cards: destinationCards, imagesResolved: false });
        return destinationCards;
      }));
      options?.onBaseCards?.(baseCards);
      const cards = await withAsyncPublicImageUrls(
        baseCards,
        (paths) => {
          const r2Paths = [...new Set(paths.filter(isR2Path))].sort();
          // Share URLs, not cards: a newer data snapshot can use the same photos.
          return singleFlight(shopImageRequests, JSON.stringify(r2Paths), () => (
            getR2ObjectUrls('shop-images', r2Paths)
          ));
        },
      );
      const currentCache = shopCardBurstCache.get(roundId);
      if (currentCache?.cards === baseCards) {
        shopCardBurstCache.set(roundId, { ...currentCache, cards, imagesResolved: true });
      }
      return cards;
    },
    async loadCollectionOutstanding(collectionServiceDate) {
      const { queue } = await loadCurrentCollectionQueue(collectionServiceDate);
      return queue
        .map((shop) => ({
          queueKey: shop.queue_key ?? `regular:${shop.shop_id}`,
          shopId: shop.shop_id,
          eventParticipationId: shop.event_participation_id,
          outstandingAmount: Number(shop.outstanding_amount),
        }));
    },
    async loadShopCreditEligibility(shopId, serviceDate) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('get_daily_credit_acknowledgement_details', {
        p_shop_id: shopId, p_service_date: serviceDate,
      });
      if (error) throw error;
      return (data ?? []).length > 0;
    },
    async loadShopBillingAccount(shopId) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('get_employee_billing_accounts', { p_shop_id: shopId });
      if (error) throw error;
      return (data as BillingAccount[] | null)?.find((account) => account.shop_id === shopId) ?? null;
    },
    getEventCardsLoadError(roundId) {
      return eventCardLoadErrors.get(roundId) ?? null;
    },
    async loadEmployeeStockState(roundId) {
      // A refresh after a write must not join a read started before that write.
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('get_employee_stock_state', {
        p_round_id: roundId,
      });
      if (error) throw error;
      return data as EmployeeStockState;
    },
    async loadDeliveryPosContext(roundStopId, options) {
      const serviceDate = options?.serviceDate ?? '';
      const key = `${serviceDate}:${roundStopId}`;
      // Quantities change after every withdrawal and delivery. Never reuse a
      // completed context or saved stock, even when revisiting the same shop.
      // A forced refresh supersedes the old read. Waiting for its deadline first
      // doubled the user's maximum wait and kept obsolete requests alive.
      if (options?.forceRefresh) {
        posContextControllers.get(key)?.abort();
        posContextRequests.delete(key);
      }

      return singleFlight(posContextRequests, key, async () => {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const controller = new AbortController();
        posContextControllers.set(key, controller);
        try {
          if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
          const client = supabase;
          const contextRpc = options.destinationKind === 'event'
            ? 'get_event_delivery_pos_context'
            : 'get_delivery_pos_context';
          const request = (async () => {
            if (!supportsPosContextParts) {
              return client.rpc(contextRpc, { p_round_stop_id: roundStopId }).abortSignal(controller.signal);
            }
            // Start both reads before awaiting either. Only a complete matching
            // pair may enable delivery confirmation.
            const [stockData, saleData] = await Promise.all(['stock', 'sale'].map(async (part) => {
              const { data, error } = await client.rpc(`${contextRpc}_part`, {
                p_round_stop_id: roundStopId, p_part: part,
              }).abortSignal(controller.signal);
              if (error) throw error;
              return data;
            }));
            const stock = stockData as Pick<DeliveryPosContext,
              'round_id' | 'round_stop_id' | 'service_date' | 'stock_source' | 'stock_check_required'> & {
              items: Array<Pick<DeliveryPosContext['items'][number], 'ice_type_id' | 'stock_quantity'>>;
            };
            const sale = saleData as Omit<DeliveryPosContext, 'items' | 'stock_source'> & {
              items: Array<Omit<DeliveryPosContext['items'][number], 'stock_quantity'>>;
            };
            const quantities = new Map(stock.items.map((item) => [item.ice_type_id, item.stock_quantity]));
            if (stock.round_stop_id !== roundStopId || sale.round_stop_id !== roundStopId
              || stock.round_id !== sale.round_id || stock.service_date !== sale.service_date
              || (serviceDate && sale.service_date !== serviceDate)
              || stock.items.length !== sale.items.length || quantities.size !== stock.items.length
              || new Set(sale.items.map((item) => item.ice_type_id)).size !== sale.items.length
              || sale.items.some((item) => !Number.isFinite(quantities.get(item.ice_type_id)))) {
              throw new Error('ข้อมูลร้านเปลี่ยนระหว่างโหลด กรุณาลองโหลดข้อมูลอีกครั้ง');
            }
            const context: DeliveryPosContext = {
              ...sale,
              stock_source: stock.stock_source,
              stock_check_required: stock.stock_check_required,
              items: sale.items.map((item) => ({ ...item, stock_quantity: quantities.get(item.ice_type_id)! })),
            };
            return { data: context, error: null };
          })();
          // Allow slow successful reads to finish, but cancel a truly stalled
          // request before releasing single-flight for a retry.
          const { data, error } = await Promise.race([
            request,
            new Promise<never>((_, reject) => {
              controller.signal.addEventListener('abort', () => reject(
                new Error('ข้อมูลร้านเปลี่ยนระหว่างโหลด กรุณาลองโหลดข้อมูลอีกครั้ง'),
              ), { once: true });
            }),
            new Promise<never>((_, reject) => {
              timeout = setTimeout(() => {
                reject(new Error('โหลดราคา สต๊อก และเงื่อนไขชำระนานเกินไป กรุณาลองใหม่'));
                controller.abort();
              }, POS_CONTEXT_TIMEOUT_MS);
            }),
          ]);
          if (controller.signal.aborted) throw new Error('ข้อมูลร้านเปลี่ยนระหว่างโหลด กรุณาลองโหลดข้อมูลอีกครั้ง');
          if (error) throw error;
          return data as DeliveryPosContext;
        } catch (loadError) {
          // A failed part also cancels its sibling instead of leaving an orphan
          // request competing with the user's next attempt.
          controller.abort();
          throw loadError;
        } finally {
          clearTimeout(timeout);
          if (posContextControllers.get(key) === controller) posContextControllers.delete(key);
        }
      });
    },
    invalidateDeliveryPosContextCache(roundStopId) {
      invalidatePosContextCache(roundStopId);
    },
    async recordEmployeeStockTransfer(payload) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('record_employee_stock_transfer', {
        p_round_id: payload.roundId,
        p_items: payload.items,
        p_idempotency_key: payload.idempotencyKey,
      });
      if (error) throw error;
      invalidatePosContextCache();
      return data as EmployeeStockState;
    },
    async recordEmployeeStockReturn(payload) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('record_employee_stock_return', {
        p_round_id: payload.roundId,
        p_items: payload.items,
        p_idempotency_key: payload.idempotencyKey,
      });
      if (error) throw error;
      invalidatePosContextCache();
      return data as EmployeeStockState;
    },
    async recordEmployeeStockDamage(payload) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('record_employee_stock_damage', {
        p_round_id: payload.roundId,
        p_items: payload.items,
        p_idempotency_key: payload.idempotencyKey,
      });
      if (error) throw error;
      invalidatePosContextCache();
      return data as EmployeeStockState;
    },
    async recordDelivery(payload) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const isEventStop = payload.destinationKind === 'event';
      const { data, error } = await supabase.rpc(
        isEventStop ? 'record_event_ice_delivery' : 'record_delivery_with_vat_check', {
        p_round_stop_id: payload.roundStopId,
        p_items: payload.items,
        p_stop_status: payload.status,
        p_note: payload.note,
        p_client_recorded_at: payload.clientRecordedAt,
        p_idempotency_key: payload.idempotencyKey,
        ...(isEventStop ? {} : {
          p_payment_term: payload.paymentTerm,
          p_approval_id: payload.approvalId ?? null,
          p_expected_vat_rate: payload.expectedVatRate ?? 0,
          p_expected_total: payload.expectedTotal ?? null,
        }),
      });
      if (error) throw error;
      invalidatePosContextCache(payload.roundStopId);
      return data as DeliveryFinancialResult;
    },
    async recordPayment(payload) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('record_payment', {
        p_shop_id: payload.shopId,
        p_allocations: [{ charge_id: payload.chargeId, amount: payload.allocatedAmount }],
        p_payment_method: payload.paymentMethod,
        p_received_amount: payload.receivedAmount,
        p_reference_number: payload.referenceNumber,
        p_evidence_path: payload.evidencePath,
        p_collection_run_id: null,
        p_expected_outstanding_amount: payload.expectedOutstandingAmount,
        p_approval_id: payload.approvalId,
        p_idempotency_key: payload.idempotencyKey,
      });
      if (error) throw error;
      invalidatePosContextCache();
      return data as FinancialPaymentResult;
    },
    async recordImmediateSale(payload) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('record_immediate_sale', {
        p_round_stop_id: payload.roundStopId,
        p_items: payload.items,
        p_note: payload.note,
        p_client_recorded_at: payload.clientRecordedAt,
        p_payment_method: payload.paymentMethod,
        p_received_amount: payload.receivedAmount,
        p_reference_number: payload.referenceNumber,
        p_evidence_path: payload.evidencePath,
        p_expected_total: payload.expectedTotal,
        p_idempotency_key: payload.idempotencyKey,
      });
      if (error) throw error;
      invalidatePosContextCache(payload.roundStopId);
      return data as ImmediateSaleResult;
    },
    async loadCasualTransactionCapability() {
      if (!supabase) return false;
      const { data, error } = await supabase.rpc('get_casual_transaction_capability');
      if (error) return false;
      const capability = data as {
        enabled?: boolean;
        version?: number;
        fulfillment_modes?: unknown;
      } | null;
      return Boolean(capability?.enabled
        && Number(capability.version) >= 2
        && Array.isArray(capability.fulfillment_modes)
        && capability.fulfillment_modes.includes('loose'));
    },
    async loadCasualTransactionContext(roundId) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('get_casual_transaction_context', {
        p_round_id: roundId,
      });
      if (error) throw error;
      return data as CasualTransactionContext;
    },
    async recordCasualTransaction(payload) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const rpcName = payload.quantity === 0
        ? 'record_casual_loose_transaction'
        : 'record_casual_transaction';
      const { data, error } = await supabase.rpc(rpcName, {
        p_round_id: payload.roundId,
        ...(payload.saleBuildingId ? { p_sale_building_id: payload.saleBuildingId, p_cash_received_by: payload.cashReceivedBy ?? null } : {}),
        p_ice_type_id: payload.iceTypeId,
        ...(payload.quantity === 0 ? {} : { p_quantity: payload.quantity }),
        p_transaction_kind: payload.transactionKind,
        p_sale_amount: payload.saleAmount,
        p_payment_method: payload.paymentMethod,
        p_received_amount: payload.receivedAmount,
        p_reference_number: payload.referenceNumber,
        p_evidence_path: payload.evidencePath,
        p_note: payload.note,
        p_client_recorded_at: payload.clientRecordedAt,
        p_idempotency_key: payload.idempotencyKey,
      });
      if (error) throw error;
      invalidatePosContextCache();
      return data as CasualTransactionResult;
    },
    async loadCasualReceiptSnapshot(transactionId) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('get_casual_receipt_snapshot', {
        p_transaction_id: transactionId,
      });
      if (error) throw error;
      return data as import('./lib/salesDocumentPrint').StoredSalesDocument;
    },
    async voidCasualTransaction(payload) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('void_casual_transaction', {
        ...(payload.cashRefundedBy !== undefined ? { p_cash_refunded_by: payload.cashRefundedBy } : {}),
        p_transaction_id: payload.transactionId,
        p_reason: payload.reason,
        p_refund_method: payload.refundMethod,
        p_reference_number: payload.referenceNumber,
        p_evidence_path: payload.evidencePath,
        p_idempotency_key: payload.idempotencyKey,
      });
      if (error) throw error;
      invalidatePosContextCache();
      return data as CasualTransactionResult;
    },
    async uploadPaymentEvidence(file, idempotencyKey) {
      return uploadPaymentEvidence(file, idempotencyKey);
    },
    async deletePaymentEvidence(path, idempotencyKey) {
      return deletePaymentEvidence(path, idempotencyKey);
    },
    async requestFinancialApproval(payload) {
      if (!supabase) throw new Error('ยังไม่ได้ตั้งค่า Supabase');
      const { data, error } = await supabase.rpc('request_financial_approval', {
        p_round_stop_id: payload.roundStopId,
        p_kind: payload.kind,
        p_items: payload.items,
        p_payment_term: payload.paymentTerm,
        p_requested_amount: payload.requestedAmount,
        p_reason: payload.reason,
        p_charge_id: payload.chargeId ?? null,
      });
      if (error) throw error;
      return data as { id: string; status: 'pending' | 'approved' | 'rejected' | 'consumed' };
    },
  };
}

const productionGateway = createSupabaseGateway();

export function EmployeeDeliveryWorkspace({
  canCollectShopPayments = true,
  canPrintCreditWithVat = false,
  casualCustomerEnabled = false,
  gateway = productionGateway,
  enableAssignedStockFlow = false,
  isActive = true,
  onDraftStateChange,
  onOpenCollection,
  onOpenEvents,
  onStockReceived,
  collectionReturnOrigin = 'courier-pos',
  collectionCloseResult = null,
  requestScope = 'default',
  printerName,
  serviceDate = toBangkokDateString(),
  stockSourceLabel = 'สต๊อกรวมประจำวัน',
  viewMode,
}: {
  canCollectShopPayments?: boolean;
  canPrintCreditWithVat?: boolean;
  casualCustomerEnabled?: boolean;
  gateway?: EmployeeDeliveryGateway;
  enableAssignedStockFlow?: boolean;
  isActive?: boolean;
  onDraftStateChange?: (state: EmployeeDeliveryDraftState) => void;
  onOpenCollection?: (request: CollectionFocusRequest) => void;
  onOpenEvents?: () => void;
  onStockReceived?: () => void;
  collectionReturnOrigin?: 'courier-pos' | 'admin-delivery';
  collectionCloseResult?: CollectionCloseResult | null;
  requestScope?: string;
  printerName?: string;
  serviceDate?: string;
  stockSourceLabel?: string;
  viewMode?: 'pos' | 'withdrawal';
}) {
  const { t } = useLanguage();
  const resolvedViewMode = viewMode ?? (enableAssignedStockFlow ? 'combined' : 'pos');
  const isBackdatedBilling = !enableAssignedStockFlow && serviceDate < toBangkokDateString();
  const [deliveryDraftState, setDeliveryDraftState] = useState<EmployeeDeliveryDraftState>({
    dirty: false,
    submitting: false,
  });
  const [casualDraftState, setCasualDraftState] = useState<EmployeeDeliveryDraftState>({
    dirty: false,
    submitting: false,
  });
  const [casualCapabilityAvailable, setCasualCapabilityAvailable] = useState(false);
  const [casualCustomerOpen, setCasualCustomerOpen] = useState(false);
  const [taskChoiceIsCredit, setTaskChoiceIsCredit] = useState(false);
  const [creditEligibilityLoading, setCreditEligibilityLoading] = useState(false);
  const [creditEligibilityError, setCreditEligibilityError] = useState<string | null>(null);
  const [creditEligibilityRetry, setCreditEligibilityRetry] = useState(0);
  const [creditSignoffOpen, setCreditSignoffOpen] = useState(false);
  const [billingOpen, setBillingOpen] = useState(false);
  const [billingAccount, setBillingAccount] = useState<BillingAccount | null>(null);
  const [billingEligibilityLoading, setBillingEligibilityLoading] = useState(false);
  const [billingEligibilityError, setBillingEligibilityError] = useState<string | null>(null);
  const [billingEligibilityRetry, setBillingEligibilityRetry] = useState(0);
  const [shopDirectory, setShopDirectory] = useState<EmployeeShopDirectoryEntry[]>([]);
  const [shopDirectoryLoading, setShopDirectoryLoading] = useState(false);
  const [shopDirectoryError, setShopDirectoryError] = useState<string | null>(null);
  const [shopDirectorySearch, setShopDirectorySearch] = useState('');
  const [shopDirectoryRetry, setShopDirectoryRetry] = useState(0);
  const casualCustomerButtonRef = useRef<HTMLButtonElement>(null);
  const casualCustomerBrowseScrollY = useRef(0);
  const casualCustomerReturnFocusPending = useRef(false);
  const lastForegroundRefreshAt = useRef(Date.now());
  const outstandingResumeInFlight = useRef(false);
  const catalogRefreshPending = useRef(false);
  const data = useEmployeeDeliveryData({
    canCollectShopPayments,
    gateway,
    enableAssignedStockFlow,
    isActive,
    requestScope,
    serviceDate,
    stockSourceLabel,
    onDraftStateChange: setDeliveryDraftState,
    onOpenCollection,
    onStockReceived,
    collectionReturnOrigin,
    collectionCloseResult,
  });
  const anySubmittingRef = useRef(data.anySubmitting);
  anySubmittingRef.current = data.anySubmitting;
  const showShopDirectory = isActive
    && resolvedViewMode !== 'withdrawal'
    && serviceDate === toBangkokDateString()
    && !data.loadingReference
    && !data.error
    && data.rounds.length === 0
    && Boolean(gateway.loadShopDirectory);

  useEffect(() => {
    let cancelled = false;
    if (!showShopDirectory || !gateway.loadShopDirectory) {
      setShopDirectory([]);
      setShopDirectoryLoading(false);
      setShopDirectoryError(null);
      return undefined;
    }

    setShopDirectory([]);
    setShopDirectoryLoading(true);
    setShopDirectoryError(null);
    void gateway.loadShopDirectory().then((shops) => {
      if (!cancelled) setShopDirectory(shops);
    }).catch((error: unknown) => {
      if (!cancelled) setShopDirectoryError(getErrorMessage(error));
    }).finally(() => {
      if (!cancelled) setShopDirectoryLoading(false);
    });
    return () => { cancelled = true; };
  }, [gateway, showShopDirectory, shopDirectoryRetry]);

  const directorySearchTerm = shopDirectorySearch.trim().toLocaleLowerCase();
  const filteredDirectoryShops = directorySearchTerm
    ? shopDirectory.filter((shop) => (
      `${shop.shop_code} ${shop.shop_name} ${shop.building_name} ${shop.floor_or_zone ?? ''}`
        .toLocaleLowerCase()
        .includes(directorySearchTerm)
    ))
    : shopDirectory;

  useEffect(() => {
    let cancelled = false;
    setTaskChoiceIsCredit(false);
    setCreditSignoffOpen(false);
    setBillingOpen(false);
    setCreditEligibilityError(null);
    setCreditEligibilityLoading(false);
    const card = data.taskChoiceCard;
    if (!isActive || !card || card.destination_kind === 'event' || !gateway.loadShopCreditEligibility) return;
    setCreditEligibilityLoading(true);
    void gateway.loadShopCreditEligibility(card.shop_id, serviceDate).then((isCredit) => {
      if (!cancelled) setTaskChoiceIsCredit(isCredit);
    }).catch((error: unknown) => {
      if (!cancelled) setCreditEligibilityError(getErrorMessage(error));
    }).finally(() => {
      if (!cancelled) setCreditEligibilityLoading(false);
    });
    return () => { cancelled = true; };
  }, [data.taskChoiceCard?.round_stop_id, data.taskChoiceCard?.shop_id, gateway, isActive, serviceDate, creditEligibilityRetry]);

  useEffect(() => {
    let cancelled = false;
    setBillingAccount(null);
    setBillingEligibilityError(null);
    setBillingEligibilityLoading(false);
    const card = data.taskChoiceCard;
    if (!isActive || !card || card.destination_kind === 'event' || !gateway.loadShopBillingAccount) return;
    setBillingEligibilityLoading(true);
    void gateway.loadShopBillingAccount(card.shop_id).then((account) => {
      if (!cancelled) setBillingAccount(account);
    }).catch((error: unknown) => {
      if (!cancelled) setBillingEligibilityError(getErrorMessage(error));
    }).finally(() => {
      if (!cancelled) setBillingEligibilityLoading(false);
    });
    return () => { cancelled = true; };
  }, [data.taskChoiceCard?.round_stop_id, data.taskChoiceCard?.shop_id, gateway, isActive, serviceDate, billingEligibilityRetry]);

  useEffect(() => {
    if (!isActive || !data.taskChoiceCard || creditSignoffOpen || billingOpen) return;
    const refreshDocuments = () => {
      setCreditEligibilityRetry((attempt) => attempt + 1);
      setBillingEligibilityRetry((attempt) => attempt + 1);
    };
    return subscribeToDataChange(['receivable', 'payment'], refreshDocuments);
  }, [isActive, data.taskChoiceCard?.shop_id, creditSignoffOpen, billingOpen]);

  useEffect(() => {
    setCasualCustomerOpen(false);
    setCasualDraftState({ dirty: false, submitting: false });
    casualCustomerReturnFocusPending.current = false;
  }, [casualCustomerEnabled, data.selectedRoundId, isActive, requestScope, resolvedViewMode, serviceDate]);

  useEffect(() => {
    let cancelled = false;
    setCasualCapabilityAvailable(false);
    if (!casualCustomerEnabled || !gateway.loadCasualTransactionCapability
      || !data.selectedRoundId || resolvedViewMode === 'withdrawal') return undefined;
    void gateway.loadCasualTransactionCapability()
      .then((available) => {
        if (!cancelled) setCasualCapabilityAvailable(available);
      })
      .catch(() => {
        if (!cancelled) setCasualCapabilityAvailable(false);
      });
    return () => { cancelled = true; };
  }, [casualCustomerEnabled, data.selectedRoundId, gateway, resolvedViewMode]);

  useLayoutEffect(() => {
    if (casualCustomerOpen || !casualCustomerReturnFocusPending.current) return;
    casualCustomerReturnFocusPending.current = false;
    casualCustomerButtonRef.current?.closest('nav')
      ?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus({ preventScroll: true });
    window.scrollTo({ top: casualCustomerBrowseScrollY.current, behavior: 'auto' });
  }, [casualCustomerOpen]);

  useEffect(() => {
    onDraftStateChange?.({
      dirty: deliveryDraftState.dirty || casualDraftState.dirty,
      submitting: deliveryDraftState.submitting || casualDraftState.submitting,
    });
  }, [casualDraftState, deliveryDraftState, onDraftStateChange]);

  useEffect(() => {
    if (!isActive) {
      catalogRefreshPending.current = true;
      return;
    }
    if (data.anySubmitting || !catalogRefreshPending.current) return;
    catalogRefreshPending.current = false;
    gateway.invalidateDeliveryPosContextCache?.();
    data.refreshShopCatalog();
    void data.loadStockState(data.selectedRoundId);
    void data.refreshOpenPosContext();
  }, [data.anySubmitting, data.loadStockState, data.selectedRoundId, data.refreshOpenPosContext, data.refreshShopCatalog, gateway, isActive]);

  useEffect(() => subscribeToDataChange(['stock', 'pos'], detail => {
    if (!isActive || data.anySubmitting) {
      catalogRefreshPending.current = true;
      return;
    }
    const fromSnapshot = detail?.source === 'offline-snapshot';
    if (!fromSnapshot) gateway.invalidateDeliveryPosContextCache?.();
    data.retryLoad();
    void data.refreshOpenPosContext(!fromSnapshot);
  }), [data.anySubmitting, data.refreshOpenPosContext, data.retryLoad, gateway, isActive]);

  useEffect(() => subscribeToDataChange(['payment', 'receivable'], () => {
    if (!isActive) return;
    void data.refreshCollectionOutstanding();
  }), [data.refreshCollectionOutstanding, isActive]);

  useEffect(() => {
    if (!isActive) return undefined;
    const refreshOnFocus = () => {
      if (document.visibilityState === 'hidden' || data.anySubmitting) return;
      const now = Date.now();
      const refreshAll = now - lastForegroundRefreshAt.current >= FOREGROUND_REFRESH_MIN_MS;
      if (!refreshAll && !data.collectionOutstandingError) return;
      lastForegroundRefreshAt.current = now;
      if (!data.collectionOutstandingLoading && !outstandingResumeInFlight.current) {
        outstandingResumeInFlight.current = true;
        void data.refreshCollectionOutstanding().finally(() => { outstandingResumeInFlight.current = false; });
      }
      if (refreshAll) {
        gateway.invalidateDeliveryPosContextCache?.();
        data.retryLoad();
        void data.refreshOpenPosContext();
      }
    };
    const refreshFromCatalogChange = () => {
      if (anySubmittingRef.current) {
        catalogRefreshPending.current = true;
        return;
      }
      data.refreshShopCatalog();
    };
    window.addEventListener('focus', refreshOnFocus);
    window.addEventListener('online', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);
    const removeResumeListeners = () => {
      window.removeEventListener('focus', refreshOnFocus);
      window.removeEventListener('online', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
    };

    const client = supabase;
    if (!client) {
      return removeResumeListeners;
    }

    const channel = client
      .channel(`employee-shop-catalog:${requestScope}:${serviceDate}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'shops',
      }, refreshFromCatalogChange)
      .subscribe();

    return () => {
      removeResumeListeners();
      void client.removeChannel(channel);
    };
  }, [data.anySubmitting, data.collectionOutstandingError, data.collectionOutstandingLoading,
    data.refreshCollectionOutstanding, data.refreshOpenPosContext, data.refreshShopCatalog, data.retryLoad,
    gateway, isActive, requestScope, serviceDate]);

  if (data.loadingReference) {
    return <EmployeeState
      title={isBackdatedBilling ? translateUi('กำลังโหลดงานวันที่ {0}', { 0: serviceDate }) : translateUi('กำลังโหลดงานวันนี้')}
      detail={translateUi('ดึงงานประจำวันและชนิดน้ำแข็ง')}
    />;
  }

  if (!data.error && data.iceTypes.length === 0) {
    return <EmployeeState title={translateUi('ยังไม่มีชนิดน้ำแข็งที่ใช้งาน')} detail={translateUi('ให้แอดมินเปิดใช้งานชนิดน้ำแข็งอย่างน้อย 1 รายการก่อนบันทึกส่ง')} />;
  }

  let detailPage: ReactNode = null;
  if (data.taskChoiceCard) {
    detailPage = (
      <div className="employee-workspace">
        {creditSignoffOpen ? <DailyCreditAcknowledgementPanel
          canPrintWithVat={canPrintCreditWithVat}
          onBack={() => setCreditSignoffOpen(false)}
          printerName={printerName}
          serviceDate={serviceDate}
          shopId={data.taskChoiceCard.shop_id}
        /> : billingOpen ? <EmployeeBillingStatementsPanel
          key={data.taskChoiceCard.shop_id}
          shopId={data.taskChoiceCard.shop_id}
          initialAccount={billingAccount}
          onAccountChange={setBillingAccount}
          onBack={() => setBillingOpen(false)}
        /> : <EmployeeShopTaskChoice
          canCollect={canCollectShopPayments}
          card={data.taskChoiceCard}
          creditEligibilityError={creditEligibilityError}
          creditEligibilityLoading={creditEligibilityLoading}
          onRetryCreditEligibility={() => setCreditEligibilityRetry((attempt) => attempt + 1)}
          onBack={data.returnFromTaskChoice}
          onCollect={data.openCollectionFromTaskChoice}
          onOpenCreditSignoff={taskChoiceIsCredit ? () => setCreditSignoffOpen(true) : undefined}
          onOpenBilling={billingAccount?.shop_id === data.taskChoiceCard.shop_id ? () => setBillingOpen(true) : undefined}
          billingEligibilityLoading={billingEligibilityLoading}
          billingEligibilityError={billingEligibilityError}
          onRetryBillingEligibility={() => setBillingEligibilityRetry((attempt) => attempt + 1)}
          onRetry={() => void data.refreshCollectionOutstanding()}
          onSend={data.sendFromTaskChoice}
          outstandingAmount={data.collectionOutstanding === null
            ? undefined
            : data.collectionOutstanding[shopOutstandingKey(data.taskChoiceCard)] ?? 0}
          outstandingError={data.collectionOutstandingError}
          outstandingLoading={data.collectionOutstandingLoading}
        />}
      </div>
    );
  } else if (data.selectedCard && data.selectedRound) {
    detailPage = (
      <div className="employee-workspace">
        <EmployeeDeliveryReview
        assignedStockState={enableAssignedStockFlow ? data.stockState : null}
        atomicImmediateSale={Boolean(gateway.recordImmediateSale) && !onOpenCollection}
        canCollectImmediatePayment={data.selectedCard.destination_kind === 'event'
          ? Boolean(onOpenCollection) && canCollectShopPayments
          : !onOpenCollection || canCollectShopPayments}
        deliveryQuantities={data.deliveryQuantities}
        posContext={data.posContext}
        posContextError={data.posContextError}
        loadingPosContext={data.loadingPosContext}
        onRetryPosContext={() => void data.refreshOpenPosContext()}
        paymentResult={data.paymentResult}
        paymentOpen={data.paymentOpen}
        paymentMethod={data.paymentMethod}
        paymentAmount={data.paymentAmount}
        paymentReference={data.paymentReference}
        paymentEvidence={data.paymentEvidence}
        paymentEvidenceUploaded={data.paymentEvidenceUploaded}
        paymentSubmitting={data.paymentSubmitting}
        approvalId={data.approvalId}
        approvalReason={data.approvalReason}
        approvalSubmitting={data.approvalSubmitting}
        enableAssignedStockFlow={enableAssignedStockFlow}
        entryError={data.entryError}
        iceTypes={data.iceTypes}
        items={data.items}
        note={data.note}
        onBack={data.attemptBack}
        onChangeShop={data.changeShop}
        onChooseProblemStatus={data.chooseProblemStatus}
        onSetQuantity={data.setDeliveryQuantity}
        onClearCart={data.clearDeliveryQuantities}
        onConfirmDelivery={data.submitDeliveryChoice}
        hasPendingDelivery={data.hasPendingDelivery}
        onRetryDelivery={data.retryPendingDelivery}
        onPaymentMethodChange={data.setPaymentMethod}
        onPaymentAmountChange={data.setPaymentAmount}
        onPaymentReferenceChange={data.setPaymentReference}
        onPaymentEvidenceChange={data.setPaymentEvidence}
        onPaymentCancel={data.cancelImmediateSaleDraft}
        onPaymentSubmit={data.handlePaymentSubmit}
        onApprovalReasonChange={data.setApprovalReason}
        onRequestApproval={data.handleRequestApproval}
        onNoteChange={data.setNote}
        onReturnToDelivery={data.returnToDelivery}
        onCorrectionSuccess={() => { data.retryLoad(); }}
        onSubmit={data.handleSubmit}
        problemOpen={data.problemOpen}
        round={data.selectedRound}
        shopCard={data.selectedCard}
        shopCards={data.roundCards}
        status={data.status}
        stockSourceLabel={stockSourceLabel}
          submitting={data.submitting}
        />
      </div>
    );
  }

  const openRounds = data.rounds.filter((r) => (r.status === 'open' || r.can_record_delivery) && !r.cancelled_at);
  const casualCustomerAvailable = Boolean(
    casualCustomerEnabled
    && casualCapabilityAvailable
    && gateway.loadCasualTransactionContext
    && gateway.recordCasualTransaction
    && gateway.loadCasualReceiptSnapshot
    && gateway.voidCasualTransaction
    && gateway.uploadPaymentEvidence
    && gateway.deletePaymentEvidence
    && data.selectedRound?.status === 'open'
    && !data.selectedRound.cancelled_at
    && resolvedViewMode !== 'withdrawal',
  );

  if (!detailPage && casualCustomerOpen && casualCustomerAvailable && data.selectedRound) {
    detailPage = (
      <div className="employee-workspace">
        <EmployeeCasualCustomerPage
          key={`${requestScope}:${data.selectedRound.id}`}
          requestScope={requestScope}
          deleteEvidence={gateway.deletePaymentEvidence!}
          loadContext={gateway.loadCasualTransactionContext!}
          loadReceipt={gateway.loadCasualReceiptSnapshot!}
          onBack={(kind) => {
            if (casualDraftState.submitting) return;
            if (casualDraftState.dirty && !window.confirm(t('unsavedConfirm'))) return;
            if (kind !== data.destinationKind) data.setDestinationKind(kind);
            casualCustomerReturnFocusPending.current = true;
            setCasualCustomerOpen(false);
          }}
          onDraftStateChange={setCasualDraftState}
          recordTransaction={gateway.recordCasualTransaction!}
          round={data.selectedRound}
          serviceDateLabel={formatEmployeeServiceDate(data.selectedRound.service_date)}
          uploadEvidence={(file, key) => gateway.uploadPaymentEvidence!(file, key, { onlineOnly: true })}
          voidTransaction={gateway.voidCasualTransaction!}
        />
      </div>
    );
  }

  // Retain loaded photos while entering a delivery or collecting payment.
  const browsePage = (
    <div style={{ display: detailPage ? 'none' : undefined }} className={`employee-workspace ${resolvedViewMode === 'withdrawal' ? 'employee-workspace--withdrawal' : ''}`}>
      <section className="employee-intro">
        <div>
          <p className="employee-eyebrow">{isBackdatedBilling ? translateUi('ออกบิลย้อนหลัง · เฉพาะแอดมิน') : translateUi('งานพนักงาน')}</p>
          <h1>{resolvedViewMode === 'withdrawal'
            ? translateUi('เติม คืน และบันทึกน้ำแข็งละลาย')
            : isBackdatedBilling
              ? translateUi('เลือกร้านเพื่อออกบิลวันที่ {0}', { 0: serviceDate })
              : translateUi('บันทึกส่ง')}</h1>
          {resolvedViewMode === 'withdrawal' ? (
            <p>{translateUi('เติมจากรถเข้าจุดถือครอง คืนของที่เหลือกลับขึ้นรถ หรือบันทึกน้ำแข็งละลายจากสต๊อกของคุณ')}</p>
          ) : null}
        </div>
        <div className="employee-intro__actions">
        {resolvedViewMode === 'pos' && onOpenEvents ? <button className="secondary-button" disabled={data.anySubmitting} onClick={onOpenEvents} type="button">
          <CalendarBlank aria-hidden="true" size={18} />{translateUi('เปิดอีเวนต์')}</button> : null}
        {data.selectedRound ? (
          <div className={`employee-round-badge ${data.selectedRound.status === 'closed' ? 'employee-round-badge--closed' : ''}`}>
            {resolvedViewMode === 'withdrawal' ? <CalendarBlank aria-hidden="true" size={24} weight="duotone" /> : null}
            <span>
              <strong>{isBackdatedBilling ? translateUi('งานย้อนหลัง') : data.selectedRound.name}</strong>
              <small>{formatEmployeeServiceDate(data.selectedRound.service_date)}</small>
            </span>
            {resolvedViewMode === 'withdrawal' && openRounds.length > 1
              ? <CaretDown aria-hidden="true" size={16} weight="bold" />
              : null}
          </div>
        ) : null}
        </div>
      </section>

      {openRounds.length > 1 ? (
        <section className="employee-filters employee-filters--round" aria-label={translateUi('เลือกงาน')}>
          <label className="employee-round-select">
            <span>{translateUi('เลือกงาน')}</span>
            <select disabled={data.anySubmitting} value={data.selectedRoundId} onChange={(event) => data.chooseRound(event.target.value)}>
              <option value="">{translateUi('เลือกงาน')}</option>
              {data.rounds.map((round) => (
                <option key={round.id} value={round.id}>
                  {round.name} · {round.service_date} · {round.cancelled_at ? translateUi('ยกเลิก') : round.status === 'open' ? translateUi('กำลังดำเนินการ') : translateUi('ปิดแล้ว')}
                </option>
              ))}
            </select>
          </label>
        </section>
      ) : null}

      {data.success ? <div aria-live="polite" className="employee-success">
        <CheckCircle aria-hidden="true" size={22} weight="fill" />
        <span>{translateUi(data.success)}</span>
        {data.latestReceiptAvailable ? <button className="employee-success__print" onClick={data.printLatestReceipt} type="button">
          <Printer aria-hidden="true" size={18} />{translateUi('พิมพ์ใบเสร็จ')}</button> : null}
      </div> : null}
      {data.error ? (
        <div className="employee-error employee-error--retry" role="alert">
          <span><WarningCircle aria-hidden="true" size={22} weight="fill" />{translateUi(data.error)}</span>
          <button disabled={data.loadingCards || data.loadingReference} onClick={data.retryLoad} type="button">{translateUi('ลองใหม่')}</button>
        </div>
      ) : null}

      {openRounds.length === 0 ? (
        <>
          <section className="employee-state" aria-labelledby="employee-no-open-round">
            <WarningCircle aria-hidden="true" size={42} />
            <h2 id="employee-no-open-round">{isBackdatedBilling
              ? translateUi('วันที่นี้ไม่มีงานประจำวันที่บันทึกได้')
              : translateUi('ยังไม่มีงานประจำวันที่เปิดอยู่')}</h2>
            <p>{isBackdatedBilling
              ? translateUi('ตรวจสอบว่าวันที่เลือกมีงานประจำวันและไม่ได้ยกเลิก แล้วโหลดข้อมูลอีกครั้ง')
              : translateUi('ให้หัวหน้าตรวจสอบการเริ่มงานและสถานะงานประจำวันของวันที่เลือก แล้วโหลดข้อมูลอีกครั้ง')}</p>
            <button className="employee-text-button" disabled={data.loadingReference} onClick={data.retryLoad} type="button">{translateUi('โหลดงานประจำวันอีกครั้ง')}</button>
          </section>
          {showShopDirectory ? (
            <section className="employee-shop-directory" aria-labelledby="employee-shop-directory-title">
              <div className="employee-shop-directory__heading">
                <div>
                  <h2 id="employee-shop-directory-title">{translateUi('รายชื่อร้านที่เปิดใช้งาน')}</h2>
                  <p>{translateUi('ดูรายชื่อร้านได้ แต่ยังลงยอดไม่ได้จนกว่าหัวหน้าจะเปิดงานประจำวัน')}</p>
                </div>
                {!shopDirectoryLoading && !shopDirectoryError
                  ? <span>{shopDirectory.length} {translateUi('ร้าน')}</span>
                  : null}
              </div>
              {shopDirectoryLoading ? <p className="employee-shop-directory__message">{translateUi('กำลังโหลดรายชื่อร้าน…')}</p> : null}
              {shopDirectoryError ? (
                <div className="employee-shop-directory__error" role="alert">
                  <span>{shopDirectoryError}</span>
                  <button onClick={() => setShopDirectoryRetry((attempt) => attempt + 1)} type="button">
                    {translateUi('ลองโหลดรายชื่อร้าน')}
                  </button>
                </div>
              ) : null}
              {!shopDirectoryLoading && !shopDirectoryError && shopDirectory.length > 0 ? (
                <>
                  <label className="employee-shop-directory__search">
                    <span>{translateUi('ค้นหาร้าน')}</span>
                    <input
                      onChange={(event) => setShopDirectorySearch(event.target.value)}
                      placeholder={translateUi('ค้นรหัสหรือชื่อร้าน')}
                      value={shopDirectorySearch}
                    />
                  </label>
                  <ul className="employee-shop-directory__list">
                    {filteredDirectoryShops.map((shop) => (
                      <li key={shop.shop_id}>
                        <span className="employee-shop-directory__code">{shop.shop_code}</span>
                        <span className="employee-shop-directory__details">
                          <strong>{shop.shop_name}</strong>
                          <small>{[shop.building_name, shop.floor_or_zone].filter(Boolean).join(' · ')}</small>
                        </span>
                      </li>
                    ))}
                    {filteredDirectoryShops.length === 0 ? (
                      <li className="employee-shop-directory__message">{translateUi('ไม่พบร้านที่ค้นหา')}</li>
                    ) : null}
                  </ul>
                </>
              ) : null}
              {!shopDirectoryLoading && !shopDirectoryError && shopDirectory.length === 0 ? (
                <p className="employee-shop-directory__message">{translateUi('ไม่พบร้าน')}</p>
              ) : null}
            </section>
          ) : null}
        </>
      ) : (
        <>
          {resolvedViewMode === 'withdrawal' || resolvedViewMode === 'combined' ? (
            <EmployeeStockTransferSection
              stockError={data.stockError}
              transferSubmitting={data.transferSubmitting}
              loadStockState={data.loadStockState}
              selectedRoundId={data.selectedRoundId}
              stockState={data.stockState}
              iceTypes={data.iceTypes}
              transferQuantities={data.transferQuantities}
              changeTransferQuantity={data.changeTransferQuantity}
              stockTransferMode={data.stockTransferMode}
              changeStockTransferMode={data.changeStockTransferMode}
              selectedRound={data.selectedRound}
              handleStockTransfer={data.handleStockTransfer}
              undoTransferQuantity={data.undoTransferQuantity}
              canUndo={data.canUndoTransfer}
              success={data.transferSuccess}
              variant={resolvedViewMode === 'withdrawal' ? 'cards' : 'table'}
              canRetryTransfer={data.canRetryTransfer}
              transferItems={data.transferItems}
            />
          ) : null}

          {resolvedViewMode === 'pos' || resolvedViewMode === 'combined' ? <EmployeeShopPicker
            isActive={isActive && !detailPage}
            enableAssignedStockFlow={enableAssignedStockFlow}
            selectedRoundId={data.selectedRoundId}
            query={data.query}
            setQuery={data.setQuery}
            selectedBuildingId={data.selectedBuildingId}
            setSelectedBuildingId={data.setSelectedBuildingId}
            buildingOptions={data.buildingOptions}
            selectedZone={data.selectedZone}
            setSelectedZone={data.setSelectedZone}
            zoneOptions={data.zoneOptions}
            destinationKind={data.destinationKind}
            setDestinationKind={data.setDestinationKind}
            selectedEventJobId={data.selectedEventJobId}
            setSelectedEventJobId={data.setSelectedEventJobId}
            eventOptions={data.eventOptions}
            loadingCards={data.loadingCards}
            collectionOutstanding={data.collectionOutstanding}
            collectionOutstandingError={data.collectionOutstandingError}
            collectionOutstandingLoading={data.collectionOutstandingLoading}
            onRetryCollectionOutstanding={() => void data.refreshCollectionOutstanding()}
            eventCardsError={data.eventCardsError}
            filteredCards={data.filteredCards}
            refreshShopImageUrl={(card) => {
              if (!card.image_path || !isR2Path(card.image_path)) {
                return Promise.resolve(card.image_url ?? null);
              }
              return refreshR2CatalogObjectUrl('shop-images', card.image_path);
            }}
            casualCustomerButtonRef={casualCustomerButtonRef}
            casualCustomerEntryVisible={casualCustomerEnabled}
            casualCustomerEntryDisabled={!casualCustomerAvailable}
            openCasualCustomer={() => {
              if (!casualCustomerAvailable) return;
              casualCustomerBrowseScrollY.current = window.scrollY;
              setCasualCustomerOpen(true);
              window.scrollTo({ top: 0, behavior: 'auto' });
            }}
            openCard={data.openCardFromPicker}
            stockState={data.stockState}
            shopButtonRefs={data.shopButtonRefs}
          /> : null}
        </>
      )}
    </div>
  );
  return <>{detailPage}{browsePage}</>;
}
