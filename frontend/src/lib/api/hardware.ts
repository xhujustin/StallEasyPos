import { apiClient, ResponseBase } from './client';
import { getDeviceUUID } from '@/lib/device';
import { Order } from './orders';
import type { HeldOrder } from '@/lib/store/cart-store';
import { formatDateTime } from '@/lib/utils';

export type HeldOrderPrintAction = 'print_receipt' | 'print_number_ticket' | 'print_kitchen' | 'print_label';

export interface DetectedPrinter {
    type: 'usb' | 'network' | 'bluetooth';
    value: string;
    label: string;
}

const optionOperationIcon = (operationType?: string) => ({
    add: '＋',
    replace: '⇄',
    remove: '－',
}[operationType || ''] || '');

const formatPrintedOption = (option: { option_name?: string; operation_type?: string; price_adjustment?: number; materials?: Array<{ quantity?: number }> }) => {
    const hasAddedMaterial = (option.materials || []).some(material => Number(material.quantity) > 0);
    const hasRemovedMaterial = (option.materials || []).some(material => Number(material.quantity) < 0);
    const inferredOperation = hasAddedMaterial && hasRemovedMaterial
        ? 'replace'
        : hasRemovedMaterial
            ? 'remove'
            : hasAddedMaterial
                ? 'add'
                : undefined;
    const icon = optionOperationIcon(option.operation_type || inferredOperation);
    const price = Number(option.price_adjustment || 0);
    return `${icon ? `${icon} ` : ''}${option.option_name || ''}${price > 0 ? ` (+$${price})` : ''}`;
};

export const hardwareApi = {
    run: async (storeId: number, action: 'print_receipt' | 'print_kitchen' | 'print_label' | 'print_number_ticket' | 'print_receipt_bundle' | 'print_shift_report' | 'open_drawer' | 'test_print' | 'scan_devices', receipt?: Record<string, unknown>, printerId?: string, printActions?: Array<'print_number_ticket' | 'print_receipt' | 'print_kitchen'>) => {
        const response = await apiClient.post<ResponseBase<string>>(`/hardware/jobs?store_id=${storeId}`, {
            action,
            device_id: getDeviceUUID(),
            printer_id: printerId,
            receipt,
            print_actions: printActions,
        });
        return response.data;
    },

    waitForJob: async (jobId: string, attempts = 30) => {
        for (let attempt = 0; attempt < attempts; attempt += 1) {
            await new Promise(resolve => setTimeout(resolve, 300));
            const response = await apiClient.get<ResponseBase<{
                status: 'pending' | 'completed' | 'failed';
                error?: string;
            }>>(`/hardware/jobs/${jobId}`);
            if (response.data.data.status === 'completed') return response.data.data;
            if (response.data.data.status === 'failed') {
                throw new Error(response.data.data.error || '硬體工作執行失敗');
            }
        }
        throw new Error('硬體工作執行逾時');
    },

    openDrawer: (storeId: number) => hardwareApi.run(storeId, 'open_drawer'),
    testPrint: async (storeId: number, printerId?: string) => {
        const queued = await hardwareApi.run(storeId, 'test_print', undefined, printerId);
        return hardwareApi.waitForJob(queued.data);
    },
    scanDevices: async (storeId: number): Promise<DetectedPrinter[]> => {
        const queued = await hardwareApi.run(storeId, 'scan_devices');
        const jobId = queued.data;
        for (let attempt = 0; attempt < 60; attempt += 1) {
            await new Promise(resolve => setTimeout(resolve, 500));
            const response = await apiClient.get<ResponseBase<{
                status: 'pending' | 'completed' | 'failed';
                devices: DetectedPrinter[];
                error?: string;
            }>>(`/hardware/jobs/${jobId}`);
            if (response.data.data.status === 'completed') return response.data.data.devices;
            if (response.data.data.status === 'failed') throw new Error(response.data.data.error || '裝置掃描失敗');
        }
        throw new Error('裝置掃描逾時');
    },
    printOrder: (storeId: number, order: Order, storeName = 'StallEasy POS', includeSkipped = false, printerId?: string) => hardwareApi.run(storeId, 'print_receipt', {
        order_no: String(order.order_no),
        shift_number: order.shift_number,
        store_name: storeName,
        created_at: formatDateTime(order.created_at, order.timezone),
        cashier: order.created_by?.nickname || order.created_by?.full_name || order.created_by?.username || '',
        payment_method: order.delivery_platform || order.payment_provider || order.payment_method || '',
        delivery_platform: order.delivery_platform,
        payment_provider: order.payment_provider,
        subtotal: order.subtotal,
        service_fee: order.service_fee,
        tax_rate: order.tax_rate,
        tax_mode: order.tax_mode,
        tax_amount: order.tax_amount,
        discount_amount: order.discount_amount,
        discount_note: order.discount_note,
        total: order.total_amount,
        cash_received: order.cash_received,
        change: order.change_amount,
        lines: order.items.filter(item => includeSkipped || !item.skip_printing).map(item => ({
            name: item.name_snapshot,
            quantity: Number(item.quantity),
            // price_snapshot already includes all option adjustments on the backend.
            amount: Number(item.price_snapshot) * Number(item.quantity),
            unit_price: Number(item.price_snapshot),
            options: (item.options || []).map((option: any) => formatPrintedOption(option)),
            note: item.note || undefined,
        })),
    }, printerId),
    printNumberTicket: (storeId: number, order: Order, storeName = 'StallEasy POS', printerId?: string) => hardwareApi.run(storeId, 'print_number_ticket', {
        order_no: String(order.order_no),
        store_name: storeName,
        created_at: formatDateTime(order.created_at, order.timezone),
        total: order.total_amount,
        lines: [],
    }, printerId),
    printKitchen: (storeId: number, order: Order, storeName = 'StallEasy POS', includeSkipped = false, printerId?: string) => hardwareApi.run(storeId, 'print_kitchen', {
        order_no: String(order.order_no),
        store_name: storeName,
        created_at: formatDateTime(order.created_at, order.timezone),
        total: order.total_amount,
        lines: order.items.filter(item => includeSkipped || !item.skip_printing).map(item => ({
            name: item.name_snapshot,
            quantity: Number(item.quantity),
            amount: Number(item.price_snapshot) * Number(item.quantity),
            unit_price: Number(item.price_snapshot),
            options: (item.options || []).map((option: any) => formatPrintedOption({ ...option, price_adjustment: 0 })),
            note: item.note || undefined,
        })),
    }, printerId),
    printLabels: (storeId: number, order: Order, storeName = 'StallEasy POS', includeSkipped = false, printerId?: string) => hardwareApi.run(storeId, 'print_label', {
        order_no: String(order.order_no),
        store_name: storeName,
        created_at: formatDateTime(order.created_at, order.timezone),
        order_type: order.order_type,
        total: order.total_amount,
        lines: order.items.filter(item => includeSkipped || !item.skip_printing).map(item => ({
            name: item.name_snapshot,
            quantity: Number(item.quantity),
            amount: Number(item.price_snapshot) * Number(item.quantity),
            unit_price: Number(item.price_snapshot),
            options: (item.options || []).map((option: any) => formatPrintedOption({ ...option, price_adjustment: 0 })),
            note: item.note || undefined,
        })),
    }, printerId),
    printReceiptBundle: (storeId: number, order: Order, storeName: string, printActions: Array<'print_number_ticket' | 'print_receipt' | 'print_kitchen'>, printerId: string) => hardwareApi.run(storeId, 'print_receipt_bundle', {
        order_no: String(order.order_no), shift_number: order.shift_number, store_name: storeName,
        created_at: formatDateTime(order.created_at, order.timezone),
        cashier: order.created_by?.nickname || order.created_by?.full_name || order.created_by?.username || '',
        payment_method: order.delivery_platform || order.payment_provider || order.payment_method || '',
        delivery_platform: order.delivery_platform, payment_provider: order.payment_provider,
        subtotal: order.subtotal, service_fee: order.service_fee, tax_rate: order.tax_rate,
        tax_mode: order.tax_mode, tax_amount: order.tax_amount, discount_amount: order.discount_amount,
        discount_note: order.discount_note, total: order.total_amount, cash_received: order.cash_received,
        change: order.change_amount,
        lines: order.items.filter(item => !item.skip_printing).map(item => ({
            name: item.name_snapshot, quantity: Number(item.quantity),
            amount: Number(item.price_snapshot) * Number(item.quantity), unit_price: Number(item.price_snapshot),
            options: (item.options || []).map((option: any) => formatPrintedOption(option)), note: item.note || undefined,
        })),
    }, printerId, printActions),
    printHeldOrder: (storeId: number, order: HeldOrder, action: HeldOrderPrintAction, storeName = 'StallEasy POS', printerId?: string, timeZone = 'Asia/Taipei') => {
        const lines = order.items.filter(item => !item.skipPrinting).map(item => ({
            name: item.name,
            quantity: Number(item.quantity),
            amount: Number(item.price) * Number(item.quantity),
            unit_price: Number(item.price),
            options: item.selectedOptions.map(option => {
                const icon = optionOperationIcon(option.operationType);
                const price = action === 'print_receipt' ? Number(option.priceAdjustment || 0) : 0;
                return `${icon ? `${icon} ` : ''}${option.optionName}${price > 0 ? ` (+$${price})` : ''}`;
            }),
            note: item.note || undefined,
        }));
        return hardwareApi.run(storeId, action, {
            order_no: String(order.orderNo ?? '—'),
            store_name: storeName,
            created_at: formatDateTime(order.createdAt, timeZone),
            pickup_at: order.pickupAt ? formatDateTime(order.pickupAt, timeZone) : undefined,
            order_type: 'take_out',
            subtotal: order.total,
            total: order.total,
            lines: action === 'print_number_ticket' ? [] : lines,
        }, printerId);
    },
    printShiftReport: (storeId: number, report: Record<string, unknown>) =>
        hardwareApi.run(storeId, 'print_shift_report', report),
};
