'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { getDeliverySettings } from './api';

const CartContext = createContext(null);

export function CartProvider({ children }) {
  const [cart, setCart] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [freeShippingThreshold, setFreeShippingThreshold] = useState(499);
  const [standardShippingFee, setStandardShippingFee] = useState(49);
  const [estimatedDeliveryDays, setEstimatedDeliveryDays] = useState('2-4 business days');
  const [returnWindowDays, setReturnWindowDays] = useState(30);

  const loadDeliverySettings = React.useCallback(() => {
    getDeliverySettings({ cache: 'no-store' })
      .then(data => {
        if (!data) return;
        if (data.free_delivery_threshold !== undefined && data.free_delivery_threshold !== null) {
          const val = parseFloat(data.free_delivery_threshold);
          if (Number.isFinite(val)) setFreeShippingThreshold(Math.max(0, val));
        }
        if (data.standard_shipping_fee !== undefined && data.standard_shipping_fee !== null) {
          const fee = parseFloat(data.standard_shipping_fee);
          if (Number.isFinite(fee)) setStandardShippingFee(Math.max(0, fee));
        }
        if (data.estimated_delivery_days) {
          setEstimatedDeliveryDays(String(data.estimated_delivery_days));
        }
        if (data.return_window_days !== undefined && data.return_window_days !== null) {
          const days = parseInt(data.return_window_days, 10);
          if (Number.isFinite(days)) setReturnWindowDays(Math.max(0, days));
        }
      })
      .catch(() => {});
  }, []);

  // Initialize cart from localStorage and lazily hydrate delivery settings
  useEffect(() => {
    let hasSavedItems = false;
    try {
      const saved = localStorage.getItem('storefront_cart');
      if (saved) {
        const parsed = JSON.parse(saved);
        setCart(parsed);
        hasSavedItems = Array.isArray(parsed) && parsed.length > 0;
      }
    } catch (e) {
      setCart([]);
    }

    // If cart already has items, fetch immediately; otherwise defer out of the critical first-paint window
    if (hasSavedItems) {
      loadDeliverySettings();
      return;
    }

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(loadDeliverySettings, { timeout: 2500 });
      return () => window.cancelIdleCallback(idleId);
    }

    const timerId = setTimeout(loadDeliverySettings, 1500);
    return () => clearTimeout(timerId);
  }, [loadDeliverySettings]);

  const saveCart = (newCart) => {
    setCart(newCart);
    try {
      localStorage.setItem('storefront_cart', JSON.stringify(newCart));
    } catch (e) {}
  };

  const showToast = (message) => {
    setToast(message);
    setTimeout(() => {
      setToast('');
    }, 2800);
  };

  const openCart = () => setIsOpen(true);
  const closeCart = () => setIsOpen(false);
  const toggleCart = () => setIsOpen(prev => !prev);

  const addToCart = (product, options = {}) => {
    const qtyToAdd = typeof options === 'number' ? options : (options.qty || 1);
    const variantId = (typeof options === 'object' && options.variant_id) || null;
    const modelName = (typeof options === 'object' && options.model_name) || '';
    const sku = (typeof options === 'object' && options.sku) || '';
    const variantInfo = (typeof options === 'object' && options.variant_info) || '';
    const size = (typeof options === 'object' && options.size) || (product.sizes && product.sizes[0]) || '';
    const color = (typeof options === 'object' && options.color) || (product.colors && product.colors[0] ? product.colors[0].name : '');
    const image = (typeof options === 'object' && options.image) || product.primary_image || (product.images && product.images[0]) || (product.gallery && product.gallery[0]) || (product.colors && product.colors[0]?.img) || product.image || '';

    const price = product.sale_price > 0 && product.sale_price < product.price
      ? parseFloat(product.sale_price)
      : parseFloat(product.price);

    const existingIndex = cart.findIndex(
      item =>
        item.id === product.id &&
        (variantId || item.variant_id ? String(item.variant_id || '') === String(variantId || '') : true) &&
        (item.model_name || '') === modelName &&
        item.size === size &&
        item.color === color
    );

    let updatedCart;
    if (existingIndex > -1) {
      updatedCart = [...cart];
      updatedCart[existingIndex].qty += qtyToAdd;
    } else {
      updatedCart = [
        ...cart,
        {
          id: product.id,
          slug: product.slug || product.id,
          name: product.name,
          price,
          originalPrice: parseFloat(product.price),
          variant_id: variantId,
          model_name: modelName,
          sku,
          variant_info: variantInfo,
          size,
          color,
          image,
          qty: qtyToAdd
        }
      ];
    }

    saveCart(updatedCart);
    showToast(`${product.name} added to your bag`);
    openCart();
  };

  const updateQty = (index, newQty) => {
    if (newQty <= 0) {
      removeFromCart(index);
      return;
    }
    const updated = [...cart];
    updated[index].qty = newQty;
    saveCart(updated);
  };

  const removeFromCart = (index) => {
    const updated = cart.filter((_, i) => i !== index);
    saveCart(updated);
  };

  const clearCart = () => {
    saveCart([]);
  };

  const count = cart.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const remainingForFreeShipping = Math.max(0, freeShippingThreshold - subtotal);
  const freeShippingProgress = freeShippingThreshold <= 0
    ? 100
    : Math.min(100, Math.round((subtotal / freeShippingThreshold) * 100));

  return (
    <CartContext.Provider
      value={{
        cart,
        count,
        subtotal,
        freeShippingThreshold,
        standardShippingFee,
        estimatedDeliveryDays,
        returnWindowDays,
        remainingForFreeShipping,
        freeShippingProgress,
        refreshDeliverySettings: loadDeliverySettings,
        isOpen,
        openCart,
        closeCart,
        toggleCart,
        addToCart,
        updateQty,
        removeFromCart,
        clearCart,
        toast,
        showToast
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within a CartProvider');
  return ctx;
}

