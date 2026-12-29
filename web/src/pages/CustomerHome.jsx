import React, { useState, useEffect } from 'react';
import { LocationChip } from '@/components/fooda/LocationGate';
import { Link } from 'react-router-dom';
import { createPageUrl } from '../utils';
import { isPromoDateActive } from "@/lib/promotions";
import { fooda } from '@/api/client';
import { useQuery } from '@tanstack/react-query';
import { Search, ChefHat, ChevronRight, Clock3 } from 'lucide-react';
import BottomNav from '../components/customer/BottomNav';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';

import NotificationBell from '../components/customer/NotificationBell';
import PromoModal from '../components/customer/PromoModal';
import VoiceOrderModal from '../components/customer/VoiceOrderModal';
import RiderRatingModal, { hasSkippedRiderRating } from '../components/customer/RiderRatingModal';
import FloatingCart from '../components/customer/FloatingCart';
import FloatingWhatsApp from '../components/customer/FloatingWhatsApp';
import HomePromoCard from '../components/customer/HomePromoCard';
import RamadanBanner from '../components/customer/RamadanBanner';
import NoInternet from '../components/NoInternet';
import ErrorBoundary from '../components/ErrorBoundary';
import { LanguageProvider } from '../components/LanguageContext';
import { StaggerItem } from '@/components/ui/motion';
import { isRestaurantOpen } from '@/utils/restaurantHours';


function CustomerHomeContent() {
  const [searchTerm, setSearchTerm] = useState('');
  const [cart, setCart] = useState([]);
  const [user, setUser] = useState(null);
  const [showPromo, setShowPromo] = useState(false);
  const [showVoiceOrder, setShowVoiceOrder] = useState(false);
  const [riderRatingOrder, setRiderRatingOrder] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);

  useEffect(() => {
    checkAuth();
  }, []);

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  useEffect(() => {
    if (!user?.email) return;
    const checkDeliveredOrders = async () => {
      try {
        const userOrders = await fooda.entities.Order.filter({ customer_email: user.email }, '-created_date', 5);
        const deliveredOrder = userOrders.find(o => o.delivery_status === 'delivered');
        if (deliveredOrder && deliveredOrder.rider_id && !hasSkippedRiderRating(deliveredOrder.id)) {
          const existingRating = await fooda.entities.RiderRating.filter({ order_id: deliveredOrder.id, customer_email: user.email });
          if (existingRating.length === 0) setRiderRatingOrder(deliveredOrder);
        }
      } catch {}
    };
    checkDeliveredOrders();
    const interval = setInterval(checkDeliveredOrders, 10000);
    return () => clearInterval(interval);
  }, [user?.email]);

  const checkAuth = async () => {
    try {
      const userData = await fooda.auth.me();
      setUser(userData);
      const onboardingDone = localStorage.getItem('onboarding_completed');
      if (!onboardingDone) { window.location.href = createPageUrl('Onboarding'); return; }
      const savedCart = localStorage.getItem('cart');
      if (savedCart) setCart(JSON.parse(savedCart));
    } catch {
      setUser(null);
    }
  };

  const { data: restaurants = [], isLoading: restaurantsLoading } = useQuery({
    queryKey: ['approved-restaurants'],
    queryFn: async () => {
      try {
        return await fooda.entities.Restaurant.filter({ is_approved: true });
      } catch {
        const res = await fooda.functions.invoke('getPublicRestaurants', {});
        return res.data;
      }
    },
    staleTime: 10 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  const { data: promoItems = [], isLoading: promoItemsLoading } = useQuery({
    queryKey: ['promo-items'],
    queryFn: async () => {
      const items = await fooda.entities.MenuItem.filter({ is_promo: true, is_available: true });
      return items.map(item => ({ ...item, restaurant: restaurants.find(r => r.id === item.restaurant_id) }))
        .filter(item => {
          if (!item.restaurant?.is_approved) return false;
          return isPromoDateActive(item);
        });
    },
    enabled: restaurants.length > 0,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const { data: chatMessages = [] } = useQuery({
    queryKey: ['chat-messages', user?.email],
    queryFn: async () => {
      if (!user?.email) return [];
      const chatId='customer:'+user.id;
      if (!chatId) return [];
      return await fooda.entities.ChatMessage.filter({ chat_id: chatId, is_read: false }, '-created_date', 10);
    },
    enabled: !!user?.email,
    refetchInterval: 30000,
    staleTime: 20000,
    refetchOnWindowFocus: false,
  });

  const unreadChatCount = chatMessages.filter(msg => (msg.sender_type === 'admin' || msg.sender_type === 'ai') && !msg.is_read).length;

  useEffect(() => {
    if (!user || localStorage.getItem('fooda-promo-pending') !== 'true') return;
    const timer = setTimeout(() => setShowPromo(true), 1200);
    return () => clearTimeout(timer);
  }, [user]);

  const handlePromoShown = () => {
    localStorage.removeItem('fooda-promo-pending');
  };

  const firstName = (user?.full_name || '').trim().split(' ')[0];

  const term = searchTerm.trim().toLowerCase();
  const filteredRestaurants = restaurants
    .filter(r => {
      const matchesSearch = !term ||
        (r.name || '').toLowerCase().includes(term) ||
        r.description?.toLowerCase().includes(term) ||
        r.cuisine_types?.some(c => c.toLowerCase().includes(term));
      return matchesSearch;
    })
    // Open restaurants first, then by rating
    .sort((a, b) => (Number(isRestaurantOpen(b)) - Number(isRestaurantOpen(a))) ||
      (b.rating || 0) - (a.rating || 0) || (b.total_reviews || 0) - (a.total_reviews || 0));


  const updateCartQuantity = (lineKey, newQuantity) => {
    if (newQuantity === 0) { removeFromCart(lineKey); return; }
    const newCart = cart.map(i => (i.cart_line_id || i.item_id) === lineKey ? { ...i, quantity: newQuantity } : i);
    setCart(newCart);
    localStorage.setItem('cart', JSON.stringify(newCart));
  };

  const removeFromCart = (lineKey) => {
    const newCart = cart.filter(i => (i.cart_line_id || i.item_id) !== lineKey);
    setCart(newCart);
    localStorage.setItem('cart', JSON.stringify(newCart));
    toast.success('Item removed from cart');
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-white">
        <NoInternet />

        {/* Header */}
        <div className="bg-white px-4 pt-[calc(1.25rem+var(--sat))] pb-4">
          <div className="max-w-2xl mx-auto">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="min-w-0">
                <div className="mb-2"><LocationChip /></div>
                <h1 className="text-[20px] font-semibold text-gray-900 leading-snug">
                  Hi{firstName ? `, ${firstName}` : ''}! 👋
                </h1>
                <p className="text-[13px] text-gray-500 leading-tight mt-1">
                  What would you like to eat today?
                </p>
              </div>
              <div className="flex items-center flex-shrink-0">
                {user ? (
                  <NotificationBell userEmail={user.email} />
                ) : (
                  <button
                    onClick={() => fooda.auth.redirectToLogin(window.location.href)}
                    className="bg-fooda-gold text-[#111111] font-semibold text-sm px-4 py-2 rounded-lg press"
                  >
                    Log In
                  </button>
                )}
              </div>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-gray-500 pointer-events-none" />
              <Input
                placeholder="Search restaurants, dishes, or cuisines"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 h-12 rounded-[14px] border-gray-200 bg-white text-[14px] shadow-none focus-visible:ring-1 focus-visible:ring-fooda-gold"
              />
            </div>
            <div className="mt-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-600 px-4 py-3.5 text-white shadow-sm">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <Clock3 className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-[15px] font-semibold leading-tight">
                    Order Anytime
                  </p>
                  <p className="mt-1 text-[12px] text-white/90">
                    Available 24/7 for your convenience
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-2xl mx-auto px-4 pt-1 pb-28 lg:pb-8">

          {!term && (
            <>
              {/* Advertise active restaurant deals and public promo codes to all visitors. */}
              <HomePromoCard />

              {/* Book a Chef */}
              <Link to={createPageUrl('Chefs')} className="block mb-5">
                <div className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-3 flex items-center gap-3 press-card">
                  <div className="w-11 h-11 rounded-xl bg-fooda-gold flex items-center justify-center flex-shrink-0">
                    <ChefHat className="w-5 h-5 f-on-gold" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-[15px] text-gray-900 leading-tight">Book a Personal Chef</p>
                    <p className="text-[12px] text-gray-500 mt-0.5 truncate">Describe your meal, a chef cooks it for you</p>
                  </div>
                  <ChevronRight className="w-5 h-5 text-gray-400 flex-shrink-0" />
                </div>
              </Link>
            </>
          )}

          {/* Restaurants */}
          {restaurantsLoading ? (
            <div className="space-y-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="bg-white rounded-2xl overflow-hidden border border-gray-100 animate-pulse">
                  <div className="h-[150px] bg-gray-100" />
                  <div className="p-3.5 space-y-2">
                    <div className="h-4 bg-gray-100 rounded w-2/3" />
                    <div className="h-3 bg-gray-100 rounded w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredRestaurants.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20">
              <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                <Search className="w-8 h-8 text-gray-300" />
              </div>
              <p className="text-gray-500 font-medium">No restaurants found</p>
              <p className="text-gray-400 text-sm mt-1">Try a different search</p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredRestaurants.map((restaurant, idx) => {
                const isOpen = isRestaurantOpen(restaurant);
                const subtitle = restaurant.description || restaurant.cuisine_types?.slice(0, 3).join(' · ') || '';
                const content = (
                  <div className={`bg-white rounded-2xl overflow-hidden border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] ${isOpen ? 'press-card' : 'opacity-60'}`}>
                    <div className="relative">
                      {restaurant.cover_image_url ? (
                        <img
                          src={restaurant.cover_image_url}
                          alt={restaurant.name}
                          loading="lazy"
                          className={`w-full h-[150px] object-cover ${!isOpen ? 'grayscale' : ''}`}
                        />
                      ) : (
                        <div className={`w-full h-[150px] f-tint-gold ${!isOpen ? 'grayscale' : ''}`} />
                      )}
                      {!isOpen && (
                        <span
                          className="absolute top-2.5 right-2.5 text-[11px] font-medium px-2.5 py-1 rounded-full shadow-sm f-float"
                        >
                          Unavailable
                        </span>
                      )}
                    </div>

                    <div className="px-3.5 py-3 flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <h3 className="font-bold text-gray-900 text-[17px] leading-tight truncate">{restaurant.name}</h3>
                        {subtitle && (
                          <p className="text-[13px] text-gray-500 mt-1 truncate">{subtitle}</p>
                        )}
                        <div className="flex items-center gap-5 mt-1.5 text-[12px] text-gray-700">
                          <span>Delivery ₦{Number(restaurant.delivery_fee || 0).toLocaleString()}</span>
                          <span>{restaurant.delivery_time || '30-45 mins'}</span>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-gray-400 flex-shrink-0" />
                    </div>
                  </div>
                );

                return (
                  <StaggerItem key={restaurant.id} index={idx}>
                    {isOpen ? (
                      <Link
                        to={user ? createPageUrl(`RestaurantDetail?id=${restaurant.id}`) : '#'}
                        onClick={!user ? (e) => { e.preventDefault(); fooda.auth.redirectToLogin(window.location.href); } : undefined}
                        className="block"
                      >
                        {content}
                      </Link>
                    ) : (
                      <div aria-disabled="true">{content}</div>
                    )}
                  </StaggerItem>
                );
              })}
            </div>
          )}
        </div>

        {/* Promo Modal */}
        {showPromo && (
          <PromoModal
            promoItems={promoItems}
            promoItemsLoading={promoItemsLoading}
            onShown={handlePromoShown}
            onClose={() => setShowPromo(false)}
          />
        )}

        <VoiceOrderModal isOpen={showVoiceOrder} onClose={() => setShowVoiceOrder(false)} restaurants={restaurants} onAddToCart={() => {}} />

        {riderRatingOrder && <RiderRatingModal order={riderRatingOrder} onClose={() => setRiderRatingOrder(null)} />}

        <FloatingCart isOpen={cartOpen} onClose={() => setCartOpen(false)} cart={cart} onUpdateQuantity={updateCartQuantity} onRemoveItem={removeFromCart} />
        <RamadanBanner />
        <FloatingWhatsApp />
        <BottomNav currentPage="CustomerHome" unreadChatCount={unreadChatCount} user={user} />
      </div>
    </ErrorBoundary>
  );
}

export default function CustomerHome() {
  return (
    <LanguageProvider>
      <CustomerHomeContent />
    </LanguageProvider>
  );
}