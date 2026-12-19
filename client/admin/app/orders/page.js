'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import { Sidebar } from '../../components/Sidebar';
import { Topbar } from '../../components/Topbar';
import { Icon } from '../../components/Icons';
import { PaginationBar, usePagination } from '../../components/PaginationBar';

const Modal = dynamic(() => import('../../components/Modal').then((m) => m.Modal), { ssr: false });
import { usePOSModal } from '../../lib/pos-modal-context';
import { useAdminAuth } from '../../lib/auth';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import {
  getAdminOrders,
  updateOrderStatus,
  processAdminOrderReturn,
  deleteAdminOrder,
  updateAdminPOSOrderItems,
  getAdminProducts,
  getAdminBranches,
  resolveAdminImageUrl
} from '../../lib/api';

export default function AdminOrdersPage() {
  const { openPOS } = usePOSModal();
  const { adminUser } = useAdminAuth();
  const isSuperAdmin = !adminUser || adminUser.role === 'admin';
  const userBranchId = adminUser?.branch_id ? String(adminUser.branch_id) : '';

  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState(isSuperAdmin ? 'all' : (userBranchId || '1'));
  const [orders, setOrders] = useState([]);
  const [orderCounts, setOrderCounts] = useState({ all: 0, online: 0, pos: 0 });
  const [orderPaginationMeta, setOrderPaginationMeta] = useState({ total: 0, page: 1, limit: 20, pages: 1 });
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return new URLSearchParams(window.location.search).get('search') || '';
    } catch {
      return '';
    }
  });
  const [activeOrderTypeTab, setActiveOrderTypeTab] = useState('all'); // 'all' | 'online' | 'pos'

  // Order Details Modal State
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [imagePreview, setImagePreview] = useState(null); // { items: [{ url, title, subtitle }], index: 0 }

  // Edit POS Order Products Modal State (Only for POS billing)
  const [editPOSOrder, setEditPOSOrder] = useState(null);
  const [editPOSItems, setEditPOSItems] = useState([]);
  const [editPOSDiscount, setEditPOSDiscount] = useState(0);
  const [editPOSNotes, setEditPOSNotes] = useState('');
  const [savingEditPOS, setSavingEditPOS] = useState(false);
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [productSearchInput, setProductSearchInput] = useState('');
  const [showCatalogDropdown, setShowCatalogDropdown] = useState(false);

  // Return & Replacement Modal State
  const [returnModalOrder, setReturnModalOrder] = useState(null);
  const [returnType, setReturnType] = useState('return'); // 'return' | 'exchange'
  const [returnReason, setReturnReason] = useState('Size mismatch');
  const [returnItemsState, setReturnItemsState] = useState([]);
  const [exchangeItemName, setExchangeItemName] = useState('');
  const [exchangeItemPrice, setExchangeItemPrice] = useState(0);
  const [processingReturn, setProcessingReturn] = useState(false);

  const [billingLedger, setBillingLedger] = useState('pakka'); // 'pakka' (accountable) | 'kaccha' (unaccountable)

  // Load branches
  useEffect(() => {
    getAdminBranches()
      .then(res => {
        if (res && Array.isArray(res.branches)) {
          setBranches(res.branches);
        }
      })
      .catch(err => console.warn('Failed to load branches:', err));
  }, []);

  useEffect(() => {
    if (adminUser?.branch_id) {
      setSelectedBranchId(String(adminUser.branch_id));
    }
  }, [adminUser]);

  const debouncedSearch = useDebouncedValue(search, 220);
  const ordersAbortRef = useRef(null);

  const openImagePopupForItems = (itemsList, startIdx = 0, orderRef = null) => {
    const normalized = (Array.isArray(itemsList) ? itemsList : [itemsList])
      .filter(Boolean)
      .map((it) => {
        const rawUrl = it.image_url || it.image || '/assets/brand-logo.png';
        const resolved = resolveAdminImageUrl(rawUrl) || '/assets/brand-logo.png';
        const variantParts = [
          it.variant_info,
          it.color,
          it.size,
          it.sku ? `SKU: ${it.sku}` : ''
        ].filter(Boolean);
        return {
          url: resolved,
          title: it.product_name || it.name || 'Product Image',
          subtitle: [
            orderRef?.order_number ? `Order #${orderRef.order_number}` : '',
            it.quantity ? `Qty: ${it.quantity}` : '',
            it.price !== undefined ? `₹${Number(it.price || 0).toFixed(2)}` : '',
            variantParts.join(' · ')
          ].filter(Boolean).join(' • ')
        };
      });
    if (normalized.length === 0) return;
    const idx = Math.max(0, Math.min(startIdx, normalized.length - 1));
    setImagePreview({ items: normalized, index: idx });
  };

  // Load orders from API with exact server-side pagination & tab counts
  const loadOrders = () => {
    if (ordersAbortRef.current) ordersAbortRef.current.abort();
    const controller = new AbortController();
    ordersAbortRef.current = controller;
    setLoadingOrders(true);
    const params = {
      status: statusFilter === 'all' ? '' : statusFilter,
      search: debouncedSearch,
      is_accountable: billingLedger === 'kaccha' ? '0' : '1',
      order_type: activeOrderTypeTab,
      page: currentPage,
      limit: pageSize
    };
    if (selectedBranchId && selectedBranchId !== 'all') {
      params.branch_id = selectedBranchId;
    }
    getAdminOrders(params, { signal: controller.signal })
      .then(data => {
        if (data && Array.isArray(data.orders)) setOrders(data.orders);
        if (data && data.counts) {
          setOrderCounts({
            all: Number(data.counts.all || 0),
            online: Number(data.counts.online || 0),
            pos: Number(data.counts.pos || 0)
          });
        }
        if (data && data.pagination) {
          setOrderPaginationMeta({
            total: Number(data.pagination.total || 0),
            page: Number(data.pagination.page || currentPage),
            limit: Number(data.pagination.limit || pageSize),
            pages: Math.max(1, Number(data.pagination.pages || 1))
          });
        }
      })
      .catch(err => {
        if (err?.name !== 'AbortError') console.warn(err);
      })
      .finally(() => {
        if (ordersAbortRef.current === controller) {
          setLoadingOrders(false);
        }
      });
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, debouncedSearch, billingLedger, selectedBranchId, activeOrderTypeTab, pageSize]);

  useEffect(() => {
    loadOrders();
    const handleOrderUpdated = () => {
      loadOrders();
    };
    window.addEventListener('np_order_updated', handleOrderUpdated);
    return () => window.removeEventListener('np_order_updated', handleOrderUpdated);
  }, [statusFilter, debouncedSearch, billingLedger, selectedBranchId, activeOrderTypeTab, currentPage, pageSize]);

  // Load catalog products only when inline editPOSOrder modal is opened
  useEffect(() => {
    if (!editPOSOrder || catalogProducts.length > 0) return;
    const branchParam = isSuperAdmin
      ? (selectedBranchId && selectedBranchId !== 'all' ? selectedBranchId : undefined)
      : (userBranchId || undefined);
    getAdminProducts({ limit: 150, view: 'summary', ...(branchParam ? { branch_id: branchParam } : {}) })
      .then(res => {
        const list = res?.products || res || [];
        if (Array.isArray(list)) setCatalogProducts(list);
      })
      .catch(() => {});
  }, [editPOSOrder, catalogProducts.length]);

  // Update order status handler (optimistic <5ms UI update + rollback on error)
  const handleUpdateStatus = (orderId, status) => {
    const snapshot = orders;
    const prevSelected = selectedOrder;
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, order_status: status } : o));
    if (selectedOrder && selectedOrder.id === orderId) {
      setSelectedOrder({ ...selectedOrder, order_status: status });
    }
    updateOrderStatus(orderId, { order_status: status }).catch((err) => {
      setOrders(snapshot);
      if (prevSelected && prevSelected.id === orderId) {
        setSelectedOrder(prevSelected);
      }
      alert(err.message || 'Error updating status');
    });
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'delivered': return 'badge-success';
      case 'shipped': return 'badge-info';
      case 'paid': return 'badge-success';
      case 'cancelled': return 'badge-danger';
      default: return 'badge-warning';
    }
  };

  const onlineCount = orderCounts.online;
  const posCount = orderCounts.pos;
  const allOrdersCount = orderCounts.all;
  const filteredOrders = orders;
  const paginatedOrders = orders;

  // ----------------------------------------------------
  // ACTION HANDLERS
  // ----------------------------------------------------

  // 1. Delete Order (with auto-restock confirmation)
  const handleDeleteOrder = async (order) => {
    const isPOS = (order.order_type || '').toLowerCase() === 'pos';
    const confirmMsg = `Are you sure you want to delete ${isPOS ? 'Walk-in / POS Bill' : 'Online Order'} #${order.order_number}?\n\nThis will permanently remove the record and automatically restore all items back to store inventory.`;

    if (!window.confirm(confirmMsg)) return;

    const snapshot = orders;
    const prevCounts = orderCounts;
    const prevSelected = selectedOrder;
    setOrders(prev => prev.filter(o => o.id !== order.id));
    setOrderCounts(prev => ({
      all: Math.max(0, prev.all - 1),
      online: isPOS ? prev.online : Math.max(0, prev.online - 1),
      pos: isPOS ? Math.max(0, prev.pos - 1) : prev.pos
    }));
    if (selectedOrder && selectedOrder.id === order.id) {
      setSelectedOrder(null);
    }

    try {
      await deleteAdminOrder(order.id, true);
      loadOrders();
    } catch (err) {
      setOrders(snapshot);
      setOrderCounts(prevCounts);
      if (prevSelected) setSelectedOrder(prevSelected);
      alert(`Delete failed: ${err.message || 'Server error'}`);
    }
  };

  // 2. Send WhatsApp Invoice / Bill
  const handleSendWhatsApp = (order) => {
    let phone = order.customer_phone || '';
    if (!phone || !phone.trim()) {
      const input = prompt(`Enter customer WhatsApp number for Order #${order.order_number}:`, '');
      if (!input || !input.trim()) return;
      phone = input.trim();
    }
    const cleanPhone = phone.replace(/\D/g, '');
    const phoneWithCode = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

    const isPOS = (order.order_type || '').toLowerCase() === 'pos';
    const itemsList = (order.items || []).map(i => `${i.quantity}x ${i.product_name}`).join(', ');

    const text =
      `*NP GRAND SHOPPING* - ${isPOS ? 'In-Store POS Bill' : 'Order Update'}\n\n` +
      `Hello ${order.customer_name || 'Valued Customer'},\n\n` +
      `*Bill / Order No:* ${order.order_number}\n` +
      `*Status:* ${(order.order_status || 'Paid').toUpperCase()}\n` +
      `*Total Amount:* Rs. ${Number(order.total_amount).toFixed(2)} (${(order.payment_method || 'Cash').toUpperCase()})\n` +
      `*Items:* ${itemsList || 'Handbag Collection'}\n\n` +
      `Thank you for shopping with us! Visit again:\nhttps://www.npgrandshopping.com\nPhone: +91 97909 04504`;

    window.open(`https://wa.me/${phoneWithCode}?text=${encodeURIComponent(text)}`, '_blank');
  };

  // 3. Open Return & Replace Modal
  const handleOpenReturnModal = (order) => {
    setReturnModalOrder(order);
    setReturnType('return');
    setReturnReason('Size mismatch');
    setExchangeItemName('');
    setExchangeItemPrice(0);

    const itemsState = (order.items || []).map(it => ({
      item_id: it.id,
      product_id: it.product_id,
      product_name: it.product_name,
      price: Number(it.price) || 0,
      max_qty: Number(it.quantity) || 1,
      return_qty: 0,
      image_url: it.image_url || it.image,
      sku: it.sku
    }));
    setReturnItemsState(itemsState);
  };

  // Submit Return / Exchange
  const handleSubmitReturn = async () => {
    if (!returnModalOrder) return;
    const selectedReturns = returnItemsState.filter(i => i.return_qty > 0);

    if (selectedReturns.length === 0) {
      alert('Please select at least 1 item and quantity to return.');
      return;
    }

    const totalRefund = selectedReturns.reduce((sum, it) => sum + (it.price * it.return_qty), 0);

    setProcessingReturn(true);
    try {
      await processAdminOrderReturn(returnModalOrder.id, {
        return_type: returnType,
        returned_items: selectedReturns.map(r => ({
          item_id: r.item_id,
          product_id: r.product_id,
          product_name: r.product_name,
          price: r.price,
          quantity: r.return_qty,
          sku: r.sku
        })),
        replacement_items: returnType === 'exchange' && exchangeItemName.trim() ? [
          {
            product_name: exchangeItemName.trim(),
            quantity: 1,
            price: Number(exchangeItemPrice) || totalRefund
          }
        ] : [],
        refund_amount: returnType === 'return' ? totalRefund : 0,
        reason: returnReason
      });

      alert(`✓ ${returnType === 'return' ? 'Return & Refund' : 'Exchange / Replacement'} processed successfully. Restocked to store inventory.`);
      setReturnModalOrder(null);
      loadOrders();
      if (selectedOrder && selectedOrder.id === returnModalOrder.id) {
        setSelectedOrder(null);
      }
    } catch (err) {
      alert(`Return failed: ${err.message || 'Server error'}`);
    } finally {
      setProcessingReturn(false);
    }
  };

  // 4. Open Edit POS Order Modal (Directly opens full-screen POS Billing Popup in Edit Mode)
  const handleOpenEditPOS = (order) => {
    openPOS(order);
  };

  // Update item quantity in POS edit modal
  const updatePOSItemQty = (index, delta) => {
    setEditPOSItems(prev => {
      const copy = [...prev];
      const newQty = copy[index].quantity + delta;
      if (newQty <= 0) {
        copy.splice(index, 1);
      } else {
        copy[index].quantity = newQty;
      }
      return copy;
    });
  };

  // Update item price in POS edit modal
  const updatePOSItemPrice = (index, newPrice) => {
    setEditPOSItems(prev => {
      const copy = [...prev];
      copy[index].price = Math.max(0, Number(newPrice) || 0);
      return copy;
    });
  };

  // Add catalog product to POS edit modal
  const handleAddProductToPOS = (prod) => {
    const price = prod.sale_price > 0 ? prod.sale_price : prod.price;
    setEditPOSItems(prev => [
      ...prev,
      {
        product_id: prod.id,
        product_name: prod.name,
        barcode: prod.barcode || `NP-${prod.id}`,
        sku: prod.barcode || null,
        hsn_code: prod.hsn_code || '4202',
        price: Number(price) || 0,
        quantity: 1,
        image_url: prod.image,
        variant_info: null
      }
    ]);
    setProductSearchInput('');
    setShowCatalogDropdown(false);
  };

  // Add custom unlisted product to POS edit modal
  const handleAddCustomToPOS = () => {
    const name = prompt('Enter Custom Item Name:');
    if (!name || !name.trim()) return;
    const priceStr = prompt('Enter Unit Price (₹):', '999');
    const price = Number(priceStr);
    if (isNaN(price) || price <= 0) return;

    setEditPOSItems(prev => [
      ...prev,
      {
        product_id: `custom-${Date.now()}`,
        product_name: name.trim(),
        barcode: `CUSTOM-${Date.now().toString().slice(-4)}`,
        sku: null,
        hsn_code: '4202',
        price: price,
        mrp: price,
        quantity: 1,
        image_url: '/assets/brand-logo.png',
        is_custom: true,
        variant_info: 'Custom Item'
      }
    ]);
  };

  // Calculated totals for POS editing
  const editFinancials = useMemo(() => {
    const rawSubtotal = editPOSItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    const disc = Math.min(Number(editPOSDiscount) || 0, rawSubtotal);
    const grandTotal = Math.max(0, rawSubtotal - disc);

    const gstRate = 18;
    const taxableAmount = Math.round((grandTotal / (1 + (gstRate / 100))) * 100) / 100;
    const totalTax = Math.round((grandTotal - taxableAmount) * 100) / 100;
    const cgstAmount = Math.round((totalTax / 2) * 100) / 100;
    const sgstAmount = Math.round((totalTax - cgstAmount) * 100) / 100;

    return {
      rawSubtotal,
      discount: disc,
      grandTotal,
      taxableAmount,
      cgstAmount,
      sgstAmount
    };
  }, [editPOSItems, editPOSDiscount]);

  // Submit POS Order Item Changes
  const handleSavePOSOrder = async () => {
    if (!editPOSOrder) return;
    if (editPOSItems.length === 0) {
      alert('Order must have at least one product.');
      return;
    }

    setSavingEditPOS(true);
    try {
      await updateAdminPOSOrderItems(editPOSOrder.id, {
        items: editPOSItems,
        discount_amount: editFinancials.discount,
        notes: editPOSNotes
      });

      alert(`✓ POS Bill #${editPOSOrder.order_number} items updated successfully and inventory resynced!`);
      setEditPOSOrder(null);
      loadOrders();
      if (selectedOrder && selectedOrder.id === editPOSOrder.id) {
        setSelectedOrder(null);
      }
    } catch (err) {
      alert(`Save failed: ${err.message || 'Server error'}`);
    } finally {
      setSavingEditPOS(false);
    }
  };

  // 5. Thermal Receipt Printing (Standard ESC/POS pure solid black)
  const printThermalReceipt = (order) => {
    if (!order) return;
    const items = order.items || [];
    const orderNo = order.order_number || `POS-${order.id}`;

    // Read fixed thermal printer settings from localStorage
    let savedSettings = { paperWidth: '80mm', copies: 1, density: '300bol' };
    try {
      const stored = localStorage.getItem('np_thermal_settings');
      if (stored) savedSettings = { ...savedSettings, ...JSON.parse(stored) };
    } catch (e) {}

    const is58mm = savedSettings.paperWidth === '58mm';
    const bodyWidth = is58mm ? '52mm' : '72mm';
    const fontSize = is58mm ? '9.5px' : '11px';
    const is300Bol = savedSettings.density === '300bol';

    // Store details (Physical receipt sample exact details)
    const storeTitle = 'NP GRAND';
    const addrLine1 = 'Rajaji saalai,Opp to';
    const addrLine2 = 'kalaisangam,Theradi';
    const addrLine3 = 'Thiruvallur - 602001';
    const phoneStr = 'Mobile No : 9655858231';
    const gstStr = 'GST No : 33AJCPN5984H1ZZ';
    const webStr = 'Website : www.npgrandshopping.com';

    // Date & Time formatting (DD/MM/YY & hh:mm A)
    const orderDate = new Date(order.created_at || Date.now());
    const dd = String(orderDate.getDate()).padStart(2, '0');
    const mm = String(orderDate.getMonth() + 1).padStart(2, '0');
    const yy = String(orderDate.getFullYear()).slice(-2);
    const dateFormatted = `${dd}/${mm}/${yy}`;

    let hours = orderDate.getHours();
    const minutes = String(orderDate.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const hh = String(hours).padStart(2, '0');
    const timeFormatted = `${hh}:${minutes} ${ampm}`;

    // Customer Name / Mobile
    const customerIdent = (order.customer_phone || order.customer_name || 'Walk-in').toUpperCase();

    // Line totals & Summary
    const totalQty = items.reduce((s, i) => s + Number(i.quantity || 1), 0);
    const totalItemsCount = items.length;
    const totalMrp = items.reduce((s, it) => s + (Number(it.mrp || it.regular_price || it.price || 0) * Number(it.quantity || 1)), 0);
    const totalGross = items.reduce((s, it) => s + (Number(it.price || 0) * Number(it.quantity || 1)), 0);
    const billDiscount = Number(order.discount || order.discount_amount || 0);
    const netPayable = Math.max(0, Math.round(Number(order.total_amount || (totalGross - billDiscount))));
    const totalSavings = Math.max(0, totalMrp - netPayable);

    // GST Slabs breakdown (Dynamic slabs calculation)
    const gstMap = {};
    items.forEach(it => {
      let rate = 0;
      if (it.gst_rate !== undefined && it.gst_rate !== null && it.gst_rate !== '') {
        rate = Number(it.gst_rate);
      } else if (it.tax_rate !== undefined && it.tax_rate !== null && it.tax_rate !== '') {
        rate = Number(it.tax_rate);
      } else if (order.is_accountable === 0) {
        rate = 0;
      } else {
        rate = 18;
      }
      if (isNaN(rate)) rate = 0;
      const itQty = Number(it.quantity || 1);
      const itPrice = Number(it.price || 0);
      const itTotal = itQty * itPrice;

      if (!gstMap[rate]) {
        gstMap[rate] = { rate, gross: 0 };
      }
      gstMap[rate].gross += itTotal;
    });

    const slabRates = Object.keys(gstMap).map(Number).sort((a, b) => a - b);
    const slabBreakup = slabRates.length > 0 ? slabRates.map(rate => {
      const slab = gstMap[rate];
      const fraction = totalGross > 0 ? (slab.gross / totalGross) : 0;
      const slabDiscount = billDiscount * fraction;
      const slabNet = Math.max(0, slab.gross - slabDiscount);

      if (rate === 0) {
        return { rate: 0, sgst: 0, cgst: 0, taxable: slabNet };
      }
      const taxable = slabNet / (1 + (rate / 100));
      const totalTax = slabNet - taxable;
      const halfTax = totalTax / 2;
      return {
        rate,
        sgst: halfTax,
        cgst: halfTax,
        taxable
      };
    }) : [
      { rate: 0, sgst: 0, cgst: 0, taxable: netPayable }
    ];

    // Loyalty Points
    const loyaltyPts = order.customer_np_points !== undefined && order.customer_np_points !== null
      ? order.customer_np_points
      : (order.points_earned || '');

    const renderReceiptBody = (copyLabel) => `
      <div class="receipt-section">
        <div class="center">
          <div class="store-title">${storeTitle}</div>
          <div class="header-line">${addrLine1}</div>
          <div class="header-line">${addrLine2}</div>
          <div class="header-line">${addrLine3}</div>
          <div class="header-line">${phoneStr}</div>
          <div class="header-line">${gstStr}</div>
          <div class="header-line">${webStr}</div>
          <div class="divider"></div>
          <div class="doc-title">TAX INVOICE</div>
          ${copyLabel && savedSettings.copies === 2 ? `<div style="font-size: 9.5px; font-weight: 800; margin-top: 1px;">[ ${copyLabel} ]</div>` : ''}
        </div>

        <div class="divider"></div>
        <div class="meta-row">
          <div class="meta-left">NAME: ${customerIdent}</div>
          <div class="meta-right"><div>Bill No: ${orderNo}</div><div>Date   : ${dateFormatted}</div><div>Time   : ${timeFormatted}</div></div>
        </div>
        <div class="divider"></div>

        <table class="items-table">
          <thead>
            <tr>
              <th class="col-item">Particulars</th>
              <th class="col-qty">Qty</th>
              <th class="col-mrp">MRP</th>
              <th class="col-rate">Rate</th>
              <th class="col-amt">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(it => {
              const itName = (it.product_name || it.name || 'ITEM').toUpperCase();
              const itQty = Number(it.quantity || 1);
              const itMrp = Number(it.mrp || it.regular_price || it.price || 0);
              const itRate = Number(it.price || 0);
              const itAmount = itQty * itRate;
              return `
                <tr>
                  <td class="col-item">${itName}</td>
                  <td class="col-qty">${itQty}</td>
                  <td class="col-mrp">${itMrp.toFixed(2)}</td>
                  <td class="col-rate">${itRate.toFixed(2)}</td>
                  <td class="col-amt">${itAmount.toFixed(2)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>

        <div class="divider"></div>
        <div class="summary-row">
          <div class="summary-left">
            <div>Tot Items: &nbsp;${totalItemsCount}</div>
            <div>Tot Qty: &nbsp;&nbsp;&nbsp;${totalQty}</div>
          </div>
          <div class="summary-right">
            <div class="flex-line"><span>Total MRP :</span><span>${totalMrp.toFixed(2)}</span></div>
            ${billDiscount > 0 ? `
              <div class="flex-line"><span>Bill Discount :</span><span>${billDiscount.toFixed(2)}</span></div>
            ` : ''}
            <div style="border-top: 1px dashed #000000; margin: 3px 0;"></div>
            <div class="flex-line net-amt"><span>Net Amt :</span><span>${netPayable.toFixed(2)}</span></div>
          </div>
        </div>

        <div class="divider"></div>
        <div class="savings-banner">
          YOU HAVE SAVED: &nbsp;${Math.max(0, Math.round(totalSavings))}
        </div>
        <div class="divider"></div>

        <table class="gst-table">
          <thead>
            <tr>
              <th class="gst-col-rate">GST %</th>
              <th class="gst-col-sgst">SGST AMT</th>
              <th class="gst-col-cgst">CGST AMT</th>
              <th class="gst-col-tax">TAXABLE AMT</th>
            </tr>
          </thead>
          <tbody>
            ${slabBreakup.map(s => `
              <tr>
                <td class="gst-col-rate">${s.rate}</td>
                <td class="gst-col-sgst">${s.sgst.toFixed(2)}</td>
                <td class="gst-col-cgst">${s.cgst.toFixed(2)}</td>
                <td class="gst-col-tax">${s.taxable.toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="divider"></div>

        <div class="loyalty-row">
          Total Loyalty Points : ${loyaltyPts !== '' ? loyaltyPts : ''}
        </div>
        <div class="divider"></div>

        <div class="terms-footer">
          <div class="terms-title">TERMS & CONDITIONS</div>
          <div>Goods once sold can't be taken back</div>
          <div>***No Exchange***No Return***</div>
          <div class="divider"></div>
          <div class="thank-you">*** Thank for Shopping Visit Again ***</div>
        </div>
      </div>
    `;

    const printHtml = `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>POS Receipt - ${orderNo}</title>
<style>
  @page {
    size: ${is58mm ? '58mm' : '80mm'} auto;
    margin: 0;
  }
  * {
    color: #000000 !important;
    -webkit-text-fill-color: #000000 !important;
    border-color: #000000 !important;
    box-sizing: border-box;
  }
  body {
    width: ${bodyWidth};
    margin: 0 auto;
    padding: 3mm 2mm;
    font-family: 'Courier New', Courier, monospace, 'Lucida Console';
    font-size: ${fontSize};
    line-height: 1.3;
    color: #000000 !important;
    -webkit-text-fill-color: #000000 !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    font-weight: 800;
    ${is300Bol ? 'text-shadow: 0 0 0.35px #000000; -webkit-font-smoothing: none;' : ''}
  }
  .receipt-section {
    page-break-inside: avoid;
  }
  .center { text-align: center; }
  .bold { font-weight: 900 !important; color: #000000 !important; }
  .store-title {
    font-size: ${is58mm ? '13px' : '15px'};
    font-weight: 900;
    letter-spacing: 0.5px;
    margin-bottom: 2px;
  }
  .header-line {
    font-size: ${is58mm ? '9px' : '10.5px'};
    line-height: 1.25;
  }
  .doc-title {
    font-size: ${is58mm ? '11px' : '12px'};
    font-weight: 900;
    letter-spacing: 0.5px;
    margin: 2px 0;
  }
  .divider {
    border-top: 1px dashed #000000 !important;
    margin: 4px 0;
  }
  .meta-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    font-size: ${fontSize};
    line-height: 1.35;
    margin: 2px 0;
  }
  .meta-left {
    text-align: left;
    max-width: 48%;
    word-break: break-word;
  }
  .meta-right {
    text-align: right;
    white-space: pre;
  }
  .items-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: ${is58mm ? '9px' : '10.5px'};
    margin: 2px 0;
  }
  .items-table th {
    border-bottom: 1px dashed #000000;
    padding: 3px 0;
    font-weight: 800;
  }
  .items-table td {
    padding: 2px 0;
    vertical-align: top;
  }
  .col-item {
    text-align: left;
    width: 28%;
    padding-left: 0 !important;
    padding-right: 2px !important;
    word-break: break-word;
    overflow-wrap: break-word;
  }
  .col-qty {
    text-align: right;
    width: 11%;
    white-space: nowrap;
    padding-left: 2px !important;
    padding-right: 4px !important;
  }
  .col-mrp {
    text-align: right;
    width: 19%;
    white-space: nowrap;
    padding-left: 2px !important;
    padding-right: 4px !important;
  }
  .col-rate {
    text-align: right;
    width: 19%;
    white-space: nowrap;
    padding-left: 2px !important;
    padding-right: 4px !important;
  }
  .col-amt {
    text-align: right;
    width: 23%;
    white-space: nowrap;
    padding-left: 4px !important;
    padding-right: 0 !important;
  }
  .summary-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    font-size: ${fontSize};
    margin: 2px 0;
  }
  .summary-left {
    text-align: left;
    line-height: 1.4;
  }
  .summary-right {
    text-align: right;
    min-width: 55%;
    line-height: 1.4;
  }
  .flex-line {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .net-amt {
    font-size: ${is58mm ? '12px' : '13.5px'};
    font-weight: 900;
  }
  .savings-banner {
    font-size: ${is58mm ? '11px' : '12px'};
    font-weight: 900;
    letter-spacing: 0.5px;
    margin: 3px 0;
  }
  .gst-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: ${is58mm ? '8.5px' : '9.5px'};
    margin: 2px 0;
  }
  .gst-table th {
    padding: 2px 0;
    font-weight: 800;
  }
  .gst-table td {
    padding: 2px 0;
  }
  .gst-col-rate {
    text-align: left;
    width: 18%;
    padding-left: 0 !important;
    padding-right: 2px !important;
  }
  .gst-col-sgst {
    text-align: right;
    width: 26%;
    white-space: nowrap;
    padding-left: 2px !important;
    padding-right: 3px !important;
  }
  .gst-col-cgst {
    text-align: right;
    width: 26%;
    white-space: nowrap;
    padding-left: 2px !important;
    padding-right: 3px !important;
  }
  .gst-col-tax {
    text-align: right;
    width: 30%;
    white-space: nowrap;
    padding-left: 3px !important;
    padding-right: 0 !important;
  }
  .loyalty-row {
    font-size: ${fontSize};
    font-weight: 800;
    margin: 3px 0;
  }
  .terms-footer {
    text-align: center;
    font-size: ${is58mm ? '9px' : '10px'};
    line-height: 1.35;
    margin-top: 4px;
  }
  .terms-title {
    font-weight: 900;
    letter-spacing: 0.5px;
  }
  .thank-you {
    font-weight: 900;
    margin-top: 2px;
  }
  .cut-divider {
    border-top: 2px dashed #000000 !important;
    margin: 16px 0;
    text-align: center;
  }
  .cut-divider span {
    background: #ffffff;
    padding: 0 6px;
    font-size: 9px;
    font-weight: 900;
    position: relative;
    top: -7px;
  }
</style>
</head>
<body>
  ${renderReceiptBody('CUSTOMER COPY')}
  ${savedSettings.copies === 2 ? `
    <div class="cut-divider"><span>--- CUT HERE / STORE COPY ---</span></div>
    ${renderReceiptBody('MERCHANT / STORE COPY')}
  ` : ''}
</body>
</html>
    `;

    const printWin = window.open('', '_blank', `width=${is58mm ? 400 : 500},height=650`);
    if (printWin) {
      printWin.document.open();
      printWin.document.write(printHtml);
      printWin.document.close();
      setTimeout(() => {
        printWin.focus();
        printWin.print();
        printWin.close();
      }, 400);
    }
  };

  // Product Autocomplete filter for POS edit modal
  const filteredCatalogSuggestions = useMemo(() => {
    if (!productSearchInput || productSearchInput.trim().length < 2) return [];
    const q = productSearchInput.trim().toLowerCase();
    return catalogProducts.filter(p =>
      (p.name || '').toLowerCase().includes(q) ||
      (p.barcode || '').toLowerCase().includes(q) ||
      (p.barcode_short_name || '').toLowerCase().includes(q)
    ).slice(0, 6);
  }, [catalogProducts, productSearchInput]);

  return (
    <div className="admin-layout">
      <Sidebar />
      <div className="admin-main">
        <Topbar title="Customer Orders Management" />

        <div className="admin-content">
          {/* Top Ledger Selection: Accountable (Pakka) vs Unaccountable (Kaccha) */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
            <div className="mobile-scroll-tabs" style={{ gap: '6px', background: '#e2e8f0', padding: '4px', borderRadius: '8px' }}>
              <button
                type="button"
                onClick={() => setBillingLedger('pakka')}
                style={{
                  padding: '7px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  whiteSpace: 'nowrap',
                  background: billingLedger === 'pakka' ? '#065935' : 'transparent',
                  color: billingLedger === 'pakka' ? '#ffffff' : '#475569',
                  fontWeight: 800,
                  fontSize: '12px',
                  cursor: 'pointer',
                  boxShadow: billingLedger === 'pakka' ? '0 1px 4px rgba(6, 89, 53, 0.25)' : 'none',
                  transition: 'all 0.15s ease'
                }}
              >
                <span className="admin-desktop-only">✓ Official Orders &amp; Pakka Bills (Accountable)</span>
                <span className="admin-mobile-only">✓ Official / Pakka</span>
              </button>
              <button
                type="button"
                onClick={() => setBillingLedger('kaccha')}
                style={{
                  padding: '7px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  whiteSpace: 'nowrap',
                  background: billingLedger === 'kaccha' ? '#0f172a' : 'transparent',
                  color: billingLedger === 'kaccha' ? '#ffffff' : '#475569',
                  fontWeight: 800,
                  fontSize: '12px',
                  cursor: 'pointer',
                  boxShadow: billingLedger === 'kaccha' ? '0 1px 4px rgba(15, 23, 42, 0.25)' : 'none',
                  transition: 'all 0.15s ease'
                }}
              >
                <span className="admin-desktop-only">⊘ Kaccha Bills Ledger (Unaccountable)</span>
                <span className="admin-mobile-only">⊘ Kaccha Bills</span>
              </button>
            </div>

            {billingLedger === 'kaccha' && (
              <div style={{ padding: '6px 14px', borderRadius: '6px', background: '#09090b', color: '#f4f4f5', fontSize: '12px', fontWeight: 700, border: '1px solid #27272a' }}>
                Unaccountable Ledger Active • Excluded from official sales &amp; GST reports
              </div>
            )}
          </div>

          {/* Order Type Tabs (Online vs Walk-in POS Billing) */}
          <div className="mobile-scroll-tabs" style={{ gap: '6px', background: '#e2e8f0', padding: '4px', borderRadius: '8px', marginBottom: '14px', width: 'fit-content' }}>
            <button
              type="button"
              onClick={() => setActiveOrderTypeTab('all')}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                whiteSpace: 'nowrap',
                background: activeOrderTypeTab === 'all' ? '#ffffff' : 'transparent',
                color: activeOrderTypeTab === 'all' ? '#0f172a' : '#64748b',
                fontWeight: activeOrderTypeTab === 'all' ? 800 : 600,
                fontSize: '12.5px',
                cursor: 'pointer',
                boxShadow: activeOrderTypeTab === 'all' ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              All ({allOrdersCount.toLocaleString('en-IN')})
            </button>
            <button
              type="button"
              onClick={() => setActiveOrderTypeTab('online')}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                whiteSpace: 'nowrap',
                background: activeOrderTypeTab === 'online' ? '#ffffff' : 'transparent',
                color: activeOrderTypeTab === 'online' ? '#0369a1' : '#64748b',
                fontWeight: activeOrderTypeTab === 'online' ? 800 : 600,
                fontSize: '12.5px',
                cursor: 'pointer',
                boxShadow: activeOrderTypeTab === 'online' ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              Online ({onlineCount.toLocaleString('en-IN')})
            </button>
            <button
              type="button"
              onClick={() => setActiveOrderTypeTab('pos')}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                whiteSpace: 'nowrap',
                background: activeOrderTypeTab === 'pos' ? '#ffffff' : 'transparent',
                color: activeOrderTypeTab === 'pos' ? '#065935' : '#64748b',
                fontWeight: activeOrderTypeTab === 'pos' ? 800 : 600,
                fontSize: '12.5px',
                cursor: 'pointer',
                boxShadow: activeOrderTypeTab === 'pos' ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease'
              }}
            >
              POS Bills ({posCount.toLocaleString('en-IN')})
            </button>
          </div>

          {/* Mobile App Search & Filter Toolbar (matches reference screenshot) */}
          <div className="mobile-only-cards" style={{ marginBottom: '12px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="mobile-search-bar">
                <div className="mobile-search-pill">
                  <span className="mobile-search-pill__icon"><Icon name="search" size={16} /></span>
                  <input
                    type="search"
                    placeholder="Search order #, name, phone..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="mobile-icon-btn mobile-icon-btn--accent"
                  onClick={loadOrders}
                  title="Refresh orders"
                  aria-label="Refresh orders"
                >
                  <Icon name="refresh" size={18} />
                </button>
              </div>
              <div className="mobile-filter-pair">
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="paid">Paid</option>
                  <option value="shipped">Shipped</option>
                  <option value="delivered">Delivered</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                {isSuperAdmin ? (
                  <select value={selectedBranchId} onChange={(e) => setSelectedBranchId(e.target.value)}>
                    <option value="all">All Branches</option>
                    {branches.map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#e0f2fe', color: '#0369a1', borderRadius: '999px', fontSize: '12px', fontWeight: 800, padding: '0 12px', border: '1px solid #bae6fd' }}>
                    {branches.find(b => String(b.id) === String(selectedBranchId))?.name || 'My Branch'}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Desktop Search & Filters */}
          <div className="desktop-only-table" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '14px' }}>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="search"
                placeholder="Search by order #, customer name, email..."
                className="form-control"
                style={{ width: '280px' }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className="form-control"
                style={{ width: '160px' }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="paid">Paid</option>
                <option value="shipped">Shipped</option>
                <option value="delivered">Delivered</option>
                <option value="cancelled">Cancelled</option>
              </select>

              {/* Branch Filter */}
              {isSuperAdmin ? (
                <select
                  className="form-control"
                  style={{ width: '200px', fontWeight: 700, borderColor: '#0ea5e9' }}
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                >
                  <option value="all">🏢 All Branches</option>
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#e0f2fe', color: '#0369a1', padding: '6px 12px', borderRadius: '8px', fontWeight: 800, fontSize: '12px', border: '1px solid #bae6fd' }}>
                  <span>🏢</span>
                  <span>{branches.find(b => String(b.id) === String(selectedBranchId))?.name || 'My Branch'}</span>
                </div>
              )}
            </div>

            <button
              type="button"
              className="admin-btn admin-btn-outline"
              onClick={loadOrders}
              style={{ fontSize: '12.5px', fontWeight: 700 }}
            >
              Refresh Orders
            </button>
          </div>

          {/* Orders Table (Desktop) + Screenshot-Style Card Rows (Mobile) */}
          <div className="admin-card">
            <div className="desktop-only-table" style={{ overflowX: 'auto' }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Order / Bill #</th>
                    <th>Branch</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th>Payment</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'center', minWidth: '190px' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: '36px', color: 'var(--muted)' }}>
                        {activeOrderTypeTab === 'online' ? 'No online orders found matching criteria.' : activeOrderTypeTab === 'pos' ? 'No walk-in / POS billing orders found.' : 'No orders recorded yet.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedOrders.map(o => {
                      const isPOS = (o.order_type || '').toLowerCase() === 'pos';
                      const isRegionalBranch = o.branch_id && Number(o.branch_id) > 1;
                      const branchLabel = o.branch_name || (o.branch_id === 3 ? 'Manali Branch' : 'Main Store');
                      return (
                        <tr key={o.id}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              {o.items && o.items[0] && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openImagePopupForItems(o.items, 0, o);
                                  }}
                                  title="Click to zoom product image"
                                  style={{
                                    padding: 0,
                                    border: '1px solid var(--line)',
                                    borderRadius: '6px',
                                    background: '#f5f5f5',
                                    cursor: 'zoom-in',
                                    overflow: 'hidden',
                                    position: 'relative',
                                    flexShrink: 0,
                                    display: 'block'
                                  }}
                                >
                                  <img
                                    src={resolveAdminImageUrl(o.items[0].image_url || o.items[0].image || '/assets/brand-logo.png')}
                                    alt={o.items[0].product_name || ''}
                                    loading="lazy"
                                    decoding="async"
                                    onError={(e) => { e.currentTarget.src = '/assets/brand-logo.png'; }}
                                    style={{ width: '40px', height: '48px', objectFit: 'cover', display: 'block' }}
                                  />
                                </button>
                              )}
                              <div>
                                <strong>{o.order_number}</strong>
                                <span style={{ marginLeft: '6px', fontSize: '10px', background: isPOS ? '#eaf4ee' : '#e0f2fe', color: isPOS ? '#065935' : '#0369a1', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                                  {isPOS ? 'POS' : 'ONLINE'}
                                </span>
                                {o.items && o.items.length > 1 && (
                                  <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
                                    <button
                                      type="button"
                                      onClick={() => openImagePopupForItems(o.items, 0, o)}
                                      style={{ background: 'none', border: 'none', padding: 0, color: '#0369a1', fontWeight: 700, fontSize: '11px', cursor: 'pointer', textDecoration: 'underline' }}
                                    >
                                      +{o.items.length - 1} more items (view images)
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: 800,
                              background: isRegionalBranch ? '#eff6ff' : '#f8fafc',
                              color: isRegionalBranch ? '#1d4ed8' : '#475569',
                              border: `1px solid ${isRegionalBranch ? '#bfdbfe' : '#e2e8f0'}`
                            }}>
                              🏢 {branchLabel}
                            </span>
                          </td>
                          <td style={{ color: 'var(--muted)' }}>{new Date(o.created_at).toLocaleDateString()}</td>
                          <td>
                            <div style={{ fontWeight: 800, color: 'var(--ink)' }}>{o.customer_name || 'Walk-in Customer'}</div>
                            {o.customer_phone ? (
                              <div style={{ marginTop: '4px' }}>
                                <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                                  {o.customer_phone}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                                  <a
                                    href={`https://wa.me/${o.customer_phone.replace(/\D/g, '').length === 10 ? `91${o.customer_phone.replace(/\D/g, '')}` : o.customer_phone.replace(/\D/g, '')}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Chat on WhatsApp"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      padding: '2px 7px',
                                      borderRadius: '4px',
                                      background: '#25D366',
                                      color: '#ffffff',
                                      fontSize: '11px',
                                      fontWeight: 800,
                                      textDecoration: 'none'
                                    }}
                                  >
                                    <span>💬</span>
                                    <span>WhatsApp</span>
                                  </a>
                                  <a
                                    href={`tel:${o.customer_phone}`}
                                    title="Direct Phone Call"
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      padding: '2px 7px',
                                      borderRadius: '4px',
                                      background: '#0284c7',
                                      color: '#ffffff',
                                      fontSize: '11px',
                                      fontWeight: 800,
                                      textDecoration: 'none'
                                    }}
                                  >
                                    <span>📞</span>
                                    <span>Call</span>
                                  </a>
                                </div>
                              </div>
                            ) : (
                              <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '2px' }}>
                                {o.customer_email || 'No phone'}
                              </div>
                            )}
                          </td>
                          <td>
                            <span style={{ textTransform: 'uppercase', fontSize: '12px', fontWeight: 600 }}>
                              {o.payment_method}
                            </span>
                          </td>
                          <td><strong>₹{Number(o.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></td>
                          <td>
                            <select
                              className={`badge ${getStatusBadge(o.order_status)}`}
                              style={{ border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}
                              value={o.order_status}
                              onChange={(e) => handleUpdateStatus(o.id, e.target.value)}
                            >
                              <option value="pending">Pending</option>
                              <option value="paid">Paid</option>
                              <option value="shipped">Shipped</option>
                              <option value="delivered">Delivered</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                          </td>

                          {/* ACTION BUTTONS GROUP */}
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', justifyContent: 'center' }}>
                              {/* 1. View Details Icon */}
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline"
                                style={{ padding: '6px 8px', borderRadius: '6px' }}
                                title="View Full Order Details"
                                onClick={() => setSelectedOrder(o)}
                              >
                                <Icon name="eye" size={15} />
                              </button>

                              {/* 2. Edit POS Products Icon (ONLY FOR POS BILLING) */}
                              {isPOS && (
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-outline"
                                  style={{ padding: '6px 8px', borderRadius: '6px', color: '#065935', borderColor: '#86efac', background: '#f0fdf4' }}
                                  title="Edit POS Products & Quantities"
                                  onClick={() => handleOpenEditPOS(o)}
                                >
                                  <Icon name="edit" size={15} />
                                </button>
                              )}

                              {/* 3. Return & Replace Icon */}
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline"
                                style={{ padding: '6px 8px', borderRadius: '6px', color: '#b45309', borderColor: '#fde68a', background: '#fffbeb' }}
                                title="Process Return or Exchange"
                                onClick={() => handleOpenReturnModal(o)}
                              >
                                <Icon name="refresh" size={15} />
                              </button>

                              {/* 4. Send WhatsApp Icon */}
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline"
                                style={{ padding: '6px 8px', borderRadius: '6px', color: '#15803d', borderColor: '#bbf7d0', background: '#f0fdf4' }}
                                title="Send WhatsApp Invoice / Tracking"
                                onClick={() => handleSendWhatsApp(o)}
                              >
                                <Icon name="whatsapp" size={15} />
                              </button>

                              {/* 5. Delete Icon */}
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline"
                                style={{ padding: '6px 8px', borderRadius: '6px', color: '#dc2626', borderColor: '#fca5a5', background: '#fef2f2' }}
                                title="Delete Order (Restores Inventory)"
                                onClick={() => handleDeleteOrder(o)}
                              >
                                <Icon name="trash" size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Screenshot-Style Card Table */}
            <div className="mobile-only-cards">
              {loadingOrders && paginatedOrders.length === 0 ? (
                <div style={{ padding: '32px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                  Loading orders...
                </div>
              ) : paginatedOrders.length === 0 ? (
                <div style={{ padding: '32px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                  {activeOrderTypeTab === 'online' ? 'No online orders found matching criteria.' : activeOrderTypeTab === 'pos' ? 'No walk-in / POS billing orders found.' : 'No orders recorded yet.'}
                </div>
              ) : (
                <div className="mobile-record-list">
                  {paginatedOrders.map(o => {
                    const isPOS = (o.order_type || '').toLowerCase() === 'pos';
                    const branchLabel = o.branch_name || (o.branch_id === 3 ? 'Manali' : 'Main Store');
                    const statusBadgeTone =
                      o.order_status === 'delivered' || o.order_status === 'paid'
                        ? 'teal'
                        : o.order_status === 'shipped'
                        ? 'blue'
                        : o.order_status === 'cancelled'
                        ? 'red'
                        : 'amber';
                    const shortStatus =
                      o.order_status === 'delivered' ? 'D'
                      : o.order_status === 'paid' ? 'P'
                      : o.order_status === 'shipped' ? 'S'
                      : o.order_status === 'cancelled' ? 'X'
                      : '•';
                    const dateStr = new Date(o.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
                    return (
                      <div key={o.id} className="mobile-record-card" onClick={() => setSelectedOrder(o)}>
                        {/* Row 1: Order # / Branch / Date + Badge & Chevron */}
                        <div className="mobile-record-row">
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Order #</div>
                            <div className="mobile-record-value" style={{ fontSize: '12px' }}>{o.order_number}</div>
                          </div>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Type</div>
                            <div className={`mobile-record-value ${isPOS ? 'mobile-record-value--green' : 'mobile-record-value--blue'}`}>
                              {isPOS ? 'POS' : 'ONLINE'}
                            </div>
                          </div>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Branch</div>
                            <div className="mobile-record-value mobile-record-value--muted" style={{ fontSize: '12px' }}>{branchLabel}</div>
                          </div>
                          <div className="mobile-record-right">
                            <span
                              className={`mobile-record-badge mobile-record-badge--${statusBadgeTone}`}
                              title={o.order_status}
                            >
                              {shortStatus}
                            </span>
                            <span className="mobile-record-chevron"><Icon name="chevronRight" size={16} /></span>
                          </div>
                        </div>

                        {/* Row 2: Customer / Phone / Payment / Status */}
                        <div className="mobile-record-row mobile-record-row--3" style={{ marginTop: '10px' }}>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Customer</div>
                            <div className="mobile-record-value" style={{ fontSize: '12.5px' }}>{o.customer_name || 'Walk-in'}</div>
                          </div>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Phone</div>
                            <div className="mobile-record-value mobile-record-value--muted" style={{ fontSize: '12px' }}>{o.customer_phone || '—'}</div>
                          </div>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Payment</div>
                            <div className="mobile-record-value" style={{ fontSize: '12px', textTransform: 'uppercase' }}>{o.payment_method || '—'}</div>
                          </div>
                        </div>

                        <div className="mobile-record-divider" />

                        {/* Row 3: Date / Items / Total / Quick Status */}
                        <div className="mobile-record-row mobile-record-row--4" style={{ alignItems: 'end' }}>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Date</div>
                            <div className="mobile-record-value" style={{ fontSize: '12px' }}>{dateStr}</div>
                          </div>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Items</div>
                            <div className="mobile-record-value" style={{ fontSize: '12px' }}>{o.items ? o.items.length : 0}</div>
                          </div>
                          <div className="mobile-record-cell">
                            <div className="mobile-record-label">Total</div>
                            <div className="mobile-record-value mobile-record-value--green" style={{ fontSize: '12.5px' }}>
                              ₹{Number(o.total_amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                            </div>
                          </div>
                          <div className="mobile-record-cell" onClick={(e) => e.stopPropagation()}>
                            <div className="mobile-record-label">Status</div>
                            <select
                              className={`badge ${getStatusBadge(o.order_status)}`}
                              style={{ border: 'none', cursor: 'pointer', fontFamily: 'inherit', width: '100%', padding: '3px 4px', fontSize: '10px', textTransform: 'capitalize' }}
                              value={o.order_status}
                              onChange={(e) => handleUpdateStatus(o.id, e.target.value)}
                            >
                              <option value="pending">Pending</option>
                              <option value="paid">Paid</option>
                              <option value="shipped">Shipped</option>
                              <option value="delivered">Delivered</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                          </div>
                        </div>

                        {/* Quick Action Buttons Strip */}
                        <div className="mobile-record-actions" style={{ marginTop: '10px', justifyContent: 'flex-start' }} onClick={(e) => e.stopPropagation()}>
                          <button type="button" className="mobile-record-action-btn" onClick={() => setSelectedOrder(o)}>
                            <Icon name="eye" size={13} /> View
                          </button>
                          {isPOS && (
                            <button type="button" className="mobile-record-action-btn" style={{ color: '#065935', borderColor: '#86efac', background: '#f0fdf4' }} onClick={() => handleOpenEditPOS(o)}>
                              <Icon name="edit" size={13} /> Edit
                            </button>
                          )}
                          <button type="button" className="mobile-record-action-btn" style={{ color: '#b45309', borderColor: '#fde68a', background: '#fffbeb' }} onClick={() => handleOpenReturnModal(o)}>
                            <Icon name="refresh" size={13} /> Return
                          </button>
                          <button type="button" className="mobile-record-action-btn" style={{ color: '#15803d', borderColor: '#bbf7d0', background: '#f0fdf4' }} onClick={() => handleSendWhatsApp(o)}>
                            <Icon name="whatsapp" size={13} /> WA
                          </button>
                          <button type="button" className="mobile-record-action-btn" style={{ color: '#dc2626', borderColor: '#fecaca', background: '#fef2f2', marginLeft: 'auto' }} onClick={() => handleDeleteOrder(o)} aria-label="Delete order">
                            <Icon name="trash" size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <PaginationBar
              page={currentPage}
              totalItems={orderPaginationMeta.total}
              pageSize={pageSize}
              totalPagesOverride={orderPaginationMeta.pages}
              onPageChange={setCurrentPage}
              onPageSizeChange={(next) => { setPageSize(next); setCurrentPage(1); }}
              itemLabel={activeOrderTypeTab === 'online' ? 'online orders' : activeOrderTypeTab === 'pos' ? 'POS bills' : 'orders'}
            />
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 1. ORDER DETAILS MODAL (Both Online & POS Billing Orders) */}
      {/* ======================================================== */}
      <Modal
        isOpen={!!selectedOrder}
        onClose={() => setSelectedOrder(null)}
        title={`Order Details: ${selectedOrder?.order_number}`}
        maxWidth="680px"
      >
        {selectedOrder && (
          <div>
            {/* Top Badge & Order Metadata */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '3px 10px',
                  borderRadius: '12px',
                  background: (selectedOrder.order_type || '').toLowerCase() === 'pos' ? '#ecfdf5' : '#e0f2fe',
                  color: (selectedOrder.order_type || '').toLowerCase() === 'pos' ? '#065935' : '#0369a1',
                  letterSpacing: '0.04em'
                }}
              >
                {(selectedOrder.order_type || '').toLowerCase() === 'pos' ? 'WALK-IN POS BILLING' : 'ONLINE STORE ORDER'}
              </span>
              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Placed on: {new Date(selectedOrder.created_at).toLocaleString('en-IN')}
              </div>
            </div>

            {/* Customer & Delivery / Register Details */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '20px', background: 'var(--surface-soft)', padding: '16px', borderRadius: '8px' }}>
              <div>
                <strong style={{ fontSize: '13px', color: '#0f172a' }}>Customer Information</strong>
                <div style={{ fontSize: '13.5px', fontWeight: 700, marginTop: '4px' }}>{selectedOrder.customer_name}</div>
                <div style={{ fontSize: '12.5px', color: 'var(--muted)' }}>{selectedOrder.customer_email || 'No email registered'}</div>
                <div style={{ fontSize: '12.5px', color: 'var(--muted)' }}>Phone: {selectedOrder.customer_phone || 'Walk-in'}</div>
              </div>

              <div>
                <strong style={{ fontSize: '13px', color: '#0f172a' }}>
                  {(selectedOrder.order_type || '').toLowerCase() === 'pos' ? 'POS Counter Register' : 'Shipping Address'}
                </strong>
                {(selectedOrder.order_type || '').toLowerCase() === 'pos' ? (
                  <div style={{ fontSize: '12.5px', marginTop: '4px', lineHeight: 1.5, color: '#334155' }}>
                    NP Grand Shopping Store Counter<br />
                    Branch: <strong>{selectedOrder.branch_name || (selectedOrder.branch_id === 3 ? 'Manali Branch' : 'Main Store')}</strong><br />
                    Payment Mode: <strong>{(selectedOrder.payment_method || 'Cash').toUpperCase()}</strong>
                  </div>
                ) : selectedOrder.shipping_address ? (
                  <div style={{ fontSize: '12.5px', marginTop: '4px', lineHeight: 1.5 }}>
                    {selectedOrder.shipping_address.line1}
                    {selectedOrder.shipping_address.line2 && `, ${selectedOrder.shipping_address.line2}`}<br />
                    {selectedOrder.shipping_address.city}, {selectedOrder.shipping_address.state} — {selectedOrder.shipping_address.postal_code}
                  </div>
                ) : (
                  <div style={{ fontSize: '12.5px', color: 'var(--muted)' }}>No shipping address stored</div>
                )}
              </div>
            </div>

            {/* Line Items List */}
            <h4 style={{ marginBottom: '12px', fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>
              Items Billed ({(selectedOrder.items || []).length})
            </h4>
            <div style={{ display: 'grid', gap: '8px', marginBottom: '20px', maxHeight: '240px', overflowY: 'auto' }}>
              {selectedOrder.items?.map((item, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', border: '1px solid var(--line)', borderRadius: '8px', background: '#ffffff', gap: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <button
                      type="button"
                      onClick={() => openImagePopupForItems(selectedOrder.items, i, selectedOrder)}
                      title="Click to view full product image"
                      style={{
                        padding: 0,
                        border: '1px solid var(--line)',
                        borderRadius: '6px',
                        background: '#f9f9f9',
                        cursor: 'zoom-in',
                        overflow: 'hidden',
                        flexShrink: 0,
                        position: 'relative',
                        display: 'block'
                      }}
                    >
                      <img
                        src={resolveAdminImageUrl(item.image_url || item.image || '/assets/brand-logo.png')}
                        alt={item.product_name}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => { e.currentTarget.src = '/assets/brand-logo.png'; }}
                        style={{ width: '48px', height: '56px', objectFit: 'cover', display: 'block' }}
                      />
                    </button>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--ink)' }}>
                        {item.quantity}x {item.product_name}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '2px' }}>
                        {[item.variant_info, item.sku ? `SKU: ${item.sku}` : ''].filter(Boolean).join(' · ')}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
                        Unit Price: ₹{parseFloat(item.price || 0).toFixed(2)}
                      </div>
                    </div>
                  </div>
                  <strong style={{ fontSize: '13.5px', whiteSpace: 'nowrap' }}>
                    ₹{parseFloat(item.total || (item.quantity * item.price) || 0).toFixed(2)}
                  </strong>
                </div>
              ))}
            </div>

            {/* Financial Summary */}
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: '12px', display: 'grid', gap: '6px', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Subtotal:</span>
                <span>₹{Number(selectedOrder.subtotal || selectedOrder.total_amount).toFixed(2)}</span>
              </div>
              {Number(selectedOrder.discount) > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16a34a', fontWeight: 600 }}>
                  <span>Discount:</span>
                  <span>−₹{Number(selectedOrder.discount).toFixed(2)}</span>
                </div>
              )}
              {selectedOrder.shipping_fee > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Shipping Fee:</span>
                  <span>₹{Number(selectedOrder.shipping_fee).toFixed(2)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '16px', borderTop: '1.5px solid var(--line)', paddingTop: '8px', color: '#065935' }}>
                <span>Net Total:</span>
                <span>₹{Number(selectedOrder.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            </div>

            {/* Modal Bottom Actions */}
            <div className="modal-footer" style={{ padding: '16px 0 0', marginTop: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {/* Print Receipt (For POS) */}
                {(selectedOrder.order_type || '').toLowerCase() === 'pos' && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-outline"
                    onClick={() => printThermalReceipt(selectedOrder)}
                    style={{ fontSize: '12px', fontWeight: 800, color: '#065935', borderColor: '#86efac' }}
                  >
                    🖨️ Re-Print Thermal Receipt
                  </button>
                )}

                {/* Edit POS Items */}
                {(selectedOrder.order_type || '').toLowerCase() === 'pos' && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-outline"
                    onClick={() => {
                      const ord = selectedOrder;
                      setSelectedOrder(null);
                      handleOpenEditPOS(ord);
                    }}
                    style={{ fontSize: '12px', fontWeight: 700 }}
                  >
                    ✏️ Edit Products
                  </button>
                )}

                {/* WhatsApp */}
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => handleSendWhatsApp(selectedOrder)}
                  style={{ fontSize: '12px', fontWeight: 700, color: '#15803d', borderColor: '#bbf7d0' }}
                >
                  💬 WhatsApp
                </button>

                {/* Return */}
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => {
                    const ord = selectedOrder;
                    setSelectedOrder(null);
                    handleOpenReturnModal(ord);
                  }}
                  style={{ fontSize: '12px', fontWeight: 700, color: '#b45309', borderColor: '#fde68a' }}
                >
                  🔄 Return / Exchange
                </button>
              </div>

              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setSelectedOrder(null)}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ======================================================== */}
      {/* 2. EDIT POS ORDER PRODUCTS MODAL (Only for POS billing) */}
      {/* ======================================================== */}
      <Modal
        isOpen={!!editPOSOrder}
        onClose={() => setEditPOSOrder(null)}
        title={`Edit Products: POS Bill #${editPOSOrder?.order_number}`}
        maxWidth="740px"
      >
        {editPOSOrder && (
          <div>
            <p style={{ fontSize: '13px', color: '#64748b', margin: '0 0 16px' }}>
              Adjust quantities, update prices, remove items, or add new items from inventory. Totals and stock will adjust automatically upon saving.
            </p>

            {/* Current Line Items Table */}
            <div style={{ background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', padding: '14px', marginBottom: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#0f172a' }}>
                  ORDER LINE ITEMS ({editPOSItems.length})
                </span>
                <button
                  type="button"
                  onClick={handleAddCustomToPOS}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '5px',
                    background: '#0f172a',
                    color: '#ffffff',
                    border: 'none',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  + Add Custom Item
                </button>
              </div>

              {editPOSItems.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
                  No items in this order. Add items below.
                </div>
              ) : (
                <div style={{ display: 'grid', gap: '8px' }}>
                  {editPOSItems.map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        background: '#ffffff',
                        padding: '10px 14px',
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        gap: '12px'
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => openImagePopupForItems(editPOSItems, idx, editPOSOrder)}
                        title="Click to view product image"
                        style={{
                          padding: 0,
                          border: '1px solid #cbd5e1',
                          borderRadius: '6px',
                          background: '#f8fafc',
                          cursor: 'zoom-in',
                          overflow: 'hidden',
                          flexShrink: 0
                        }}
                      >
                        <img
                          src={resolveAdminImageUrl(item.image_url || item.image || '/assets/brand-logo.png')}
                          alt={item.product_name}
                          onError={(e) => { e.currentTarget.src = '/assets/brand-logo.png'; }}
                          style={{ width: '38px', height: '44px', objectFit: 'cover', display: 'block' }}
                        />
                      </button>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '13px', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.product_name}
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          Code: {item.barcode || item.sku || 'N/A'}
                        </div>
                      </div>

                      {/* Unit Price input */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '11.5px', color: '#64748b' }}>₹</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.price}
                          onChange={(e) => updatePOSItemPrice(idx, e.target.value)}
                          style={{
                            width: '80px',
                            padding: '6px 8px',
                            borderRadius: '5px',
                            border: '1.5px solid #cbd5e1',
                            fontSize: '12.5px',
                            fontWeight: 700,
                            textAlign: 'right'
                          }}
                        />
                      </div>

                      {/* Quantity Stepper */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          onClick={() => updatePOSItemQty(idx, -1)}
                          style={{
                            width: '26px',
                            height: '26px',
                            borderRadius: '4px',
                            background: '#f1f5f9',
                            border: '1px solid #cbd5e1',
                            cursor: 'pointer',
                            fontWeight: 800
                          }}
                        >
                          -
                        </button>
                        <span style={{ minWidth: '24px', textAlign: 'center', fontWeight: 800, fontSize: '13px' }}>
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updatePOSItemQty(idx, 1)}
                          style={{
                            width: '26px',
                            height: '26px',
                            borderRadius: '4px',
                            background: '#f1f5f9',
                            border: '1px solid #cbd5e1',
                            cursor: 'pointer',
                            fontWeight: 800
                          }}
                        >
                          +
                        </button>
                      </div>

                      {/* Line Total */}
                      <div style={{ width: '85px', textAlign: 'right', fontWeight: 800, fontSize: '13px', color: '#065935' }}>
                        ₹{(item.quantity * item.price).toFixed(2)}
                      </div>

                      {/* Remove item */}
                      <button
                        type="button"
                        onClick={() => updatePOSItemQty(idx, -item.quantity)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#dc2626',
                          cursor: 'pointer',
                          padding: '4px',
                          display: 'flex',
                          alignItems: 'center'
                        }}
                        title="Remove product from order"
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Add Product from Catalog Autocomplete */}
            <div style={{ marginBottom: '18px', position: 'relative' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                ADD ANOTHER PRODUCT FROM CATALOG:
              </label>
              <input
                type="text"
                placeholder="Type product name or barcode (e.g. Handbag, NP-1048)..."
                value={productSearchInput}
                onChange={(e) => {
                  setProductSearchInput(e.target.value);
                  setShowCatalogDropdown(true);
                }}
                onFocus={() => {
                  if (filteredCatalogSuggestions.length > 0) setShowCatalogDropdown(true);
                }}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '6px',
                  border: '1.5px solid #cbd5e1',
                  fontSize: '13px'
                }}
              />

              {showCatalogDropdown && filteredCatalogSuggestions.length > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    background: '#ffffff',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
                    zIndex: 100,
                    marginTop: '4px',
                    maxHeight: '200px',
                    overflowY: 'auto'
                  }}
                >
                  {filteredCatalogSuggestions.map(p => (
                    <div
                      key={p.id}
                      onClick={() => handleAddProductToPOS(p)}
                      style={{
                        padding: '10px 14px',
                        borderBottom: '1px solid #f1f5f9',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        cursor: 'pointer',
                        fontSize: '12.5px'
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = '#f8fafc'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = '#ffffff'; }}
                    >
                      <div>
                        <strong>{p.name}</strong>
                        <span style={{ marginLeft: '6px', color: '#065935', fontSize: '11px', fontWeight: 700 }}>
                          [{p.barcode || `NP-${p.id}`}]
                        </span>
                      </div>
                      <strong style={{ color: '#0f172a' }}>
                        ₹{p.sale_price > 0 ? p.sale_price : p.price}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Financial Totals Recalculation */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', background: '#f1f5f9', padding: '14px', borderRadius: '8px', marginBottom: '20px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '4px' }}>
                  DISCOUNT AMOUNT (₹):
                </label>
                <input
                  type="number"
                  min="0"
                  value={editPOSDiscount}
                  onChange={(e) => setEditPOSDiscount(Math.max(0, parseFloat(e.target.value) || 0))}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '5px', border: '1.5px solid #cbd5e1', fontSize: '13px', fontWeight: 700 }}
                />
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  Subtotal: ₹{editFinancials.rawSubtotal.toFixed(2)}
                </div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  GST 18% (CGST: ₹{editFinancials.cgstAmount.toFixed(2)}, SGST: ₹{editFinancials.sgstAmount.toFixed(2)})
                </div>
                <div style={{ fontSize: '16px', fontWeight: 900, color: '#065935', marginTop: '4px' }}>
                  NEW NET PAYABLE: ₹{editFinancials.grandTotal.toFixed(2)}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setEditPOSOrder(null)}
                disabled={savingEditPOS}
              >
                Cancel
              </button>

              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={handleSavePOSOrder}
                disabled={savingEditPOS}
                style={{ background: '#065935', borderColor: '#065935' }}
              >
                {savingEditPOS ? 'Saving Changes...' : 'Save & Update Stock'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ======================================================== */}
      {/* 3. RETURN & REPLACE MODAL */}
      {/* ======================================================== */}
      <Modal
        isOpen={!!returnModalOrder}
        onClose={() => setReturnModalOrder(null)}
        title={`Process Return / Replacement: #${returnModalOrder?.order_number}`}
        maxWidth="640px"
      >
        {returnModalOrder && (
          <div>
            {/* Return Type Segment Toggle */}
            <div style={{ display: 'flex', gap: '8px', background: '#f1f5f9', padding: '4px', borderRadius: '8px', marginBottom: '16px' }}>
              <button
                type="button"
                onClick={() => setReturnType('return')}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '6px',
                  border: 'none',
                  background: returnType === 'return' ? '#ffffff' : 'transparent',
                  color: returnType === 'return' ? '#b45309' : '#64748b',
                  fontWeight: 800,
                  fontSize: '12.5px',
                  cursor: 'pointer',
                  boxShadow: returnType === 'return' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none'
                }}
              >
                Return &amp; Refund
              </button>
              <button
                type="button"
                onClick={() => setReturnType('exchange')}
                style={{
                  flex: 1,
                  padding: '8px',
                  borderRadius: '6px',
                  border: 'none',
                  background: returnType === 'exchange' ? '#ffffff' : 'transparent',
                  color: returnType === 'exchange' ? '#065935' : '#64748b',
                  fontWeight: 800,
                  fontSize: '12.5px',
                  cursor: 'pointer',
                  boxShadow: returnType === 'exchange' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none'
                }}
              >
                Product Replacement / Exchange
              </button>
            </div>

            {/* Select Items to Return */}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                SELECT ITEM(S) AND QUANTITIES TO RETURN:
              </label>

              <div style={{ display: 'grid', gap: '8px' }}>
                {returnItemsState.map((it, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      background: it.return_qty > 0 ? '#fffbeb' : '#ffffff'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <button
                        type="button"
                        onClick={() => openImagePopupForItems(returnItemsState, idx, returnModalOrder)}
                        title="Click to view product image"
                        style={{
                          padding: 0,
                          border: '1px solid #cbd5e1',
                          borderRadius: '6px',
                          background: '#f8fafc',
                          cursor: 'zoom-in',
                          overflow: 'hidden',
                          flexShrink: 0
                        }}
                      >
                        <img
                          src={resolveAdminImageUrl(it.image_url || it.image || '/assets/brand-logo.png')}
                          alt={it.product_name}
                          onError={(e) => { e.currentTarget.src = '/assets/brand-logo.png'; }}
                          style={{ width: '38px', height: '44px', objectFit: 'cover', display: 'block' }}
                        />
                      </button>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '13px', color: '#0f172a' }}>{it.product_name}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>
                          Purchased: {it.max_qty} &bull; Unit Price: ₹{it.price.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '11.5px', color: '#475569', fontWeight: 700 }}>Return Qty:</span>
                      <select
                        value={it.return_qty}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          setReturnItemsState(prev => {
                            const copy = [...prev];
                            copy[idx].return_qty = val;
                            return copy;
                          });
                        }}
                        style={{ padding: '4px 8px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px', fontWeight: 700 }}
                      >
                        {Array.from({ length: it.max_qty + 1 }).map((_, n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* If Replacement: Replacement Details */}
            {returnType === 'exchange' && (
              <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#0f172a', marginBottom: '6px' }}>
                  REPLACEMENT PRODUCT DETAILS:
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '10px' }}>
                  <input
                    type="text"
                    placeholder="Replacement item name / size..."
                    value={exchangeItemName}
                    onChange={(e) => setExchangeItemName(e.target.value)}
                    style={{ padding: '8px 10px', borderRadius: '5px', border: '1.5px solid #cbd5e1', fontSize: '12.5px' }}
                  />
                  <input
                    type="number"
                    placeholder="Price (₹)"
                    value={exchangeItemPrice}
                    onChange={(e) => setExchangeItemPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                    style={{ padding: '8px 10px', borderRadius: '5px', border: '1.5px solid #cbd5e1', fontSize: '12.5px' }}
                  />
                </div>
              </div>
            )}

            {/* Return Reason */}
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                REASON FOR {returnType.toUpperCase()}:
              </label>
              <select
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: '6px', border: '1.5px solid #cbd5e1', fontSize: '13px' }}
              >
                <option value="Size mismatch">Size mismatch / Customer fit</option>
                <option value="Defective or damaged">Defective or damaged item</option>
                <option value="Customer change of mind">Customer change of mind</option>
                <option value="Incorrect item dispatched">Incorrect item delivered</option>
                <option value="Other">Other store adjustment</option>
              </select>
            </div>

            {/* Modal Footer */}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setReturnModalOrder(null)}
                disabled={processingReturn}
              >
                Cancel
              </button>

              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={handleSubmitReturn}
                disabled={processingReturn}
                style={{ background: returnType === 'return' ? '#b45309' : '#065935', borderColor: returnType === 'return' ? '#b45309' : '#065935' }}
              >
                {processingReturn ? 'Processing...' : `Confirm & Process ${returnType === 'return' ? 'Refund' : 'Replacement'}`}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ======================================================== */}
      {/* 4. PRODUCT IMAGE POPUP LIGHTBOX (Walk-In POS & Online) */}
      {/* ======================================================== */}
      {imagePreview && imagePreview.items && imagePreview.items[imagePreview.index] && (
        <div
          onClick={() => setImagePreview(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.82)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10050,
            padding: '20px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '14px',
              maxWidth: '580px',
              width: '100%',
              overflow: 'hidden',
              boxShadow: '0 24px 64px rgba(0,0,0,0.4)'
            }}
          >
            <div style={{ padding: '12px 16px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {imagePreview.items[imagePreview.index].title}
                </div>
                {imagePreview.items[imagePreview.index].subtitle && (
                  <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                    {imagePreview.items[imagePreview.index].subtitle}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setImagePreview(null)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#334155',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                Close
              </button>
            </div>

            <div style={{ background: '#f8fafc', padding: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '320px', maxHeight: '72vh' }}>
              <img
                src={imagePreview.items[imagePreview.index].url}
                alt={imagePreview.items[imagePreview.index].title}
                onError={(e) => { e.currentTarget.src = '/assets/brand-logo.png'; }}
                style={{ maxWidth: '100%', maxHeight: '65vh', objectFit: 'contain', borderRadius: '8px' }}
              />
            </div>

            {imagePreview.items.length > 1 && (
              <div style={{ padding: '10px 16px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#ffffff' }}>
                <button
                  type="button"
                  onClick={() => setImagePreview((prev) => ({
                    ...prev,
                    index: (prev.index - 1 + prev.items.length) % prev.items.length
                  }))}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  &larr; Prev Item
                </button>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>
                  Item {imagePreview.index + 1} of {imagePreview.items.length}
                </span>
                <button
                  type="button"
                  onClick={() => setImagePreview((prev) => ({
                    ...prev,
                    index: (prev.index + 1) % prev.items.length
                  }))}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  Next Item &rarr;
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

