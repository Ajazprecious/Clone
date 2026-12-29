import React from 'react';
import Hero, { Nav } from '@/components/fooda/Hero';
import { FoodMarquee, HowItWorks, Tracking, Restaurants, Partner, Cities, AppBand, Footer } from '@/components/fooda/Sections';

export default function LandingHome() {
  return (
    <div id="top" className="fooda-landing min-h-screen bg-white overflow-x-hidden">
      <Nav />
      <main>
        <Hero />
        <FoodMarquee />
        <HowItWorks />
        <Tracking />
        <Restaurants />
        <Partner />
        <Cities />
        <AppBand />
      </main>
      <Footer />
    </div>
  );
}
