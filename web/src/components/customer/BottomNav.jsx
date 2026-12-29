import React, { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Home,
  MessageCircle,
  ReceiptText,
  ShoppingCart,
  Sparkles,
  User,
} from 'lucide-react';

const navItems = [
  { label: 'Home', icon: Home, to: '/CustomerHome', page: 'CustomerHome' },
  {
    label: 'Promos',
    icon: Sparkles,
    to: '/Promos',
    page: 'Promos',
  },
  { label: 'Cart', icon: ShoppingCart, to: '/Cart', page: 'Cart' },
  { label: 'Orders', icon: ReceiptText, to: '/OrderHistory', page: 'OrderHistory' },
  { label: 'Chat', icon: MessageCircle, to: '/LiveChat', page: 'LiveChat' },
  {
    label: 'Profile',
    icon: User,
    to: '/CustomerSettings',
    page: 'CustomerSettings',
  },
];

const MotionLink = motion(Link);
const SPRING = { type: 'spring', stiffness: 500, damping: 32, mass: 0.6 };

export default function BottomNav({ unreadChatCount = 0, user }) {
  const location = useLocation();
  const [cartCount, setCartCount] = useState(0);

  useEffect(() => {
    const updateCartCount = () => {
      try {
        const cart = JSON.parse(localStorage.getItem('cart') || '[]');
        setCartCount(cart.reduce((sum, item) => sum + (item.quantity || 1), 0));
      } catch {
        setCartCount(0);
      }
    };
    updateCartCount();
    window.addEventListener('storage', updateCartCount);
    const interval = setInterval(updateCartCount, 500);
    return () => {
      window.removeEventListener('storage', updateCartCount);
      clearInterval(interval);
    };
  }, []);

  if (!user) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-gray-200 pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-stretch justify-around px-1 pt-2 pb-3 max-w-md mx-auto">
        {navItems.map(({ label, icon: Icon, page, to }) => {
          const isActive =
            location.pathname === to || location.pathname.startsWith(`${to}/`);
          return (
            <MotionLink
              key={page}
              to={to}
              whileTap={{ scale: 0.86 }}
              transition={SPRING}
              onClick={() => {
                if (navigator.vibrate) navigator.vibrate(8);
              }}
              className="flex flex-col items-center justify-center gap-1 px-1 py-1 relative flex-1"
            >
              <div className="relative">
                <Icon
                  className={`w-5 h-5 transition-colors duration-200 ${
                    isActive ? 'text-fooda-gold' : 'text-gray-700'
                  }`}
                  strokeWidth={isActive ? 2.2 : 1.8}
                />
                {page === 'Cart' && cartCount > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 bg-fooda-red text-white text-[9px] rounded-full flex items-center justify-center font-bold">
                    {cartCount > 9 ? '9+' : cartCount}
                  </span>
                )}
                {page === 'LiveChat' && unreadChatCount > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 bg-fooda-red text-white text-[9px] rounded-full flex items-center justify-center font-bold">
                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                  </span>
                )}
              </div>
              <span
                className={`text-[10px] font-medium transition-colors duration-200 ${
                  isActive ? 'text-fooda-gold' : 'text-gray-700'
                }`}
              >
                {label}
              </span>
            </MotionLink>
          );
        })}
      </div>
    </div>
  );
}