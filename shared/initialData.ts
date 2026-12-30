import type { DatabaseState, StoredUser } from './dbTypes.ts';

export const HEAD_ADMIN_EMAIL = 'chibuikeexcellent592@gmail.com';
export const HEAD_ADMIN_NAME = 'Chibuike Excellent';
export const HEAD_ADMIN_DEFAULT_PASSWORD = 'goodluck901.';
export const HEAD_ADMIN_REFERRAL_CODE = 'SUREADMIN';

export function getLatestStockTutorials(now = new Date().toISOString()): DatabaseState['tutorials'] {
  return [
    {
      id: 'tut_moniepoint',
      title: 'How to Fund Your Wallet Automatically (Payrep MFB)',
      category: 'Wallet & Funding',
      duration: '2 min read',
      summary:
        'Copy your personal Payrep MFB account number from the blue funding card in Wallet and transfer any amount for automatic instant credit.',
      content:
        '1. Open Wallet & Fund from your dashboard menu.\n2. Look at your blue Payrep MFB ATM card and copy your personal dedicated account number.\n3. Open any Nigerian bank app (OPay, PalmPay, Moniepoint, Kuda, GTBank, Access, etc.) and transfer any amount to that account.\n4. Your SureDeal Store wallet credits automatically within seconds — no receipt upload needed.\n5. Backup option: If you ever use the Manual Bank Transfer card below, upload a clear payment receipt screenshot and our team will verify and credit your wallet.',
      videoUrl: '',
      createdAt: now,
    },
    {
      id: 'tut_sms_otp',
      title: 'How to Buy Virtual Numbers & Receive OTP Codes',
      category: 'Buy Number',
      duration: '2 min read',
      summary:
        'Pick a country, choose your app service, tap any live price option, and receive your OTP instantly in My Orders with automatic refund protection.',
      content:
        '1. Open Buy Number from your menu.\n2. Step 1 — Select your preferred country from the live list (or search by country name).\n3. Step 2 — Select the app or platform you want to verify (WhatsApp, Telegram, Google, OpenAI, and hundreds more).\n4. Step 3 — Tap any available live price button sorted from lowest to highest. Your order opens automatically inside My Orders.\n5. Copy your assigned phone number into your app and wait for the live OTP code to appear. You can tap Check OTP to refresh, Request Another SMS if needed, or Cancel & Refund if no code arrives.',
      videoUrl: '',
      createdAt: now,
    },
  ];
}

export function createInitialDatabaseState(
  adminPasswordHash: string,
  now = new Date().toISOString(),
): DatabaseState {
  const adminUser: StoredUser = {
    id: 'usr_head_admin',
    name: HEAD_ADMIN_NAME,
    email: HEAD_ADMIN_EMAIL,
    passwordHash: adminPasswordHash,
    role: 'admin',
    isMainAdmin: true,
    authProvider: 'email',
    emailVerified: true,
    balance: 250000,
    status: 'active',
    referralCode: HEAD_ADMIN_REFERRAL_CODE,
    createdAt: now,
  };

  return {
    settings: {
      siteName: 'SureDeal Store',
      siteTagline: 'Digital solutions for every market',
      siteLogoUrl: '',
      siteNameColorMode: 'split',
      siteNameColor1: '#0F172A',
      siteNameColor2: '#2563EB',
      siteNameSplitRule: 'words',
      siteNameThemeTarget: 'first',
      siteNameAutoTheme: true,
      seasonalTheme: 'none',
      seasonalBannerEnabled: true,
      seasonalHeadline: '',
      seasonalEffectsEnabled: true,
      seasonalCustomEmoji: '✨',
      seasonalCustomColor: '#2563EB',
      mainAdminEmail: HEAD_ADMIN_EMAIL,
      currencyCode: 'NGN',
      currencySymbol: '₦',
      announcementBanner: '',
      pinnedTickerEnabled: true,
      pinnedTickerText:
        'Welcome to SureDeal Store — Automatic Payrep MFB Wallet Funding, Instant Marketplace Delivery & Live Virtual OTP Numbers Active 24/7.',
      pinnedTickerTheme: 'blue',
      brandColor: '#2563EB',
      accentColor: '#0EA5E9',
      surfaceBgLight: '#F8FAFC',
      surfaceBgDark: '#0B0F17',
      colorPreset: 'royal-blue',
      maintenanceMode: false,
      supportEmail: 'chibuikeexcellent592@gmail.com',
      supportWhatsapp: '+2347031537390',
      supportTelegram: '',
      supportPrimaryChannel: 'whatsapp',
      supportGroupPlatform: 'whatsapp',
      supportGroupName: 'SureDeal Store Official Group',
      supportGroupUrl: 'https://wa.me/2347031537390',
      supportDeskNote: 'Reach our support team anytime on WhatsApp, Telegram, or join our official group below.',
      supportAllowTickets: true,
      supportDeskLayout: 'grid_3',
      supportCardStyle: 'tinted',
      supportHeroBannerEnabled: true,
      supportHeroBadge: '24/7 Priority Helpdesk',
      supportHeroTitle: 'Direct Support & Official Community',
      supportResponseTimeLabel: 'Typical reply: Under 5 mins',
      supportHoursLabel: 'Mon – Sun · 24/7 Live Desk',
      supportWhatsappLabel: 'WhatsApp Support',
      supportWhatsappButtonText: 'Chat on WhatsApp',
      supportTelegramLabel: 'Telegram Support',
      supportTelegramButtonText: 'Open Telegram',
      supportGroupButtonText: 'Join Official Group',
      showFloatingWhatsapp: true,
      communityChannelEnabled: true,
      communityChannelPlatform: 'whatsapp',
      communityChannelTitle: 'SureDeal Store News',
      communityChannelSubtitle: 'Get exclusive updates & drops',
      communityChannelUrl: 'https://wa.me/2347031537390',
      communityChannelCta: 'Join WhatsApp',
      creatorName: 'Excellent',
      creatorUrl: '',
      brandMigratedV2: true,
      brandMigratedV3: true,
      dashboardNoticeEnabled: true,
      dashboardNoticeText:
        'This platform provides digital tools for legitimate use only. Users are responsible.',
      dashboardNoticeTone: 'amber',
      dashboardWalletBadge: '',
      dashboardWalletTitle: 'Dashboard Overview, {{NAME}}',
      dashboardWalletSubtitle:
        'Fund your wallet automatically with Payrep MFB, buy virtual OTP numbers, and shop instant digital assets.',
      dashboardBalanceLabel: 'Account Balance',
      dashboardFundButtonLabel: 'Add Funds',
      dashboardHistoryButtonLabel: 'History',
      dashboardBanners: [],
      sectionLabels: {},
      welcomeModalEnabled: true,
      welcomeModalBadge: 'ANNOUNCEMENT',
      welcomeModalTitle: 'Welcome to SureDeal Store',
      welcomeModalMessage:
        'Every purchase is paid straight from your wallet and delivered instantly. Fund your wallet, buy in one tap, and your credentials appear in your Vault immediately.',
      welcomeModalPrimaryLabel: 'Join Community',
      welcomeModalCopyLabel: 'Copy Link',
      welcomeModalDismissLabel: 'Got it',
      welcomeModalUrl: '',
      smsPrimeLabel: 'Prime',
      smsAlternateLabel: 'Alternate',
      smsAlternateMode: 'discount',
      smsAlternateDiscountPct: 15,
      profitCostPercentMarketplace: 45,
      profitCostPercentSms: 55,
      profitCostPercentBoosting: 50,
      allowNewSignups: true,
      requireEmailVerification: true,
      googleAuthEnabled: false,
      googleClientId: '',
      enableSmsService: true,
      enableBoostingService: true,
      enableMarketplace: true,
      allowPromoCodes: true,
      showLandingShowcase: true,
      showLandingRates: true,
      adminNotifyPhone: '+2347031537390',
      adminWebhookUrl: '',
      autoApproveDeposits: false,
      minimumDeposit: 500,
      maxDepositAmount: 5000000,
      depositBonusPercent: 0,
      smsOrderExpiryMinutes: 15,
      smsUsdToNgnRate: 1650,
      smsMarkupPercent: 35,
      smsFixedMarkupNgn: 0,
      smsMinPriceNgn: 300,
      showPopularBadges: true,
      leaderboardVisible: true,
      supportCannedReplies: [
        'We have reviewed your request and updated your account. Please refresh and verify.',
        'Your wallet funding has been verified and credited to your SureDeal Store balance.',
        'Please share your Order ID and screenshot so our team can assist right away.',
      ],
      blockedEmailDomains: [],
      blockedNameKeywords: [],
      authSessionEpoch: 1,
      flashSaleEnabled: false,
      flashSaleLabel: 'Flash Sale',
      flashSalePercent: 15,
      flashSaleTarget: 'all',
      flashSaleEndsAt: '',
      referralBonusAmount: 500,
      welcomePromoEnabled: false,
      welcomePromoAmount: 500,
      landingVideoUrl: '',
      bankName: 'MONIEPOINT',
      bankAccountNumber: '7031537390',
      bankAccountName: 'UCHECHI BLESSING OJI',
      bankTransferEnabled: true,
      paymentLinkEnabled: true,
      paymentLinkUrl: 'https://pay.paymonetra.com/l/128c12212515f6',
      paymentLinkProviderName: 'Paymonetra',
      paymentLinkLabel: 'Pay Online (Payment Link)',
      paymentLinkNote:
        'Click "Pay Now" to complete your payment on our secure checkout page, then return here to submit your amount and receipt or transaction reference so our team can credit your wallet.',
      paymentLinkRequireReceipt: true,
      defaultBuyWarning: '',
      defaultBuyWarningLevel: 'serious',
      heroKicker: "Africa's all-in-one marketplace for digital growth",
      heroHeadline: 'All-in-One Digital Tools & Growth Services in Africa',
      heroSecondaryHeadline:
        'SMS Verification, Social Boosting, VPN, Proxy & Verified Accounts — Fast, Secure & Affordable.',
      heroSubheadline:
        'Verify WhatsApp, Telegram, and global accounts with instant one-time codes, launch high-retention social boosting campaigns, and acquire CLiproxy, 9Proxy, PIAVPN, and verified accounts from one clean dashboard.',
      heroPrimaryCta: 'Get Started',
      heroSecondaryCta: 'Explore Services',
      snapshotKicker: 'Live Catalog Snapshot',
      snapshotTitle: 'Instant Delivery Hub',
      snapshotBadge: 'Active Now',
      snapshotFooterText: 'Instant Vault Delivery & 24/7 Automated Dispatch',
      servicesKicker: 'What You Can Do Here',
      servicesTitle: 'Built for creators, agencies, and digital marketers',
      landingStats: [
        { value: '99.4%', label: 'Campaign completion & auto-refill reliability' },
        { value: '10+ Countries', label: 'Clean SMS OTP carrier coverage worldwide' },
        { value: 'Unified Wallet', label: 'Fast Naira deposits inside your dashboard' },
        { value: 'Instant Vault', label: 'Zero-wait Login, Password & 2FA delivery' },
      ],
      landingShowcaseCards: [
        {
          id: 'sc_boost',
          category: 'Social Boosting',
          deliveryType: 'Creator Growth',
          title: 'Instagram & TikTok Viral Velocity',
          shortSpec: 'High-retention followers, reels views, and instant engagement campaigns.',
          priceLabel: '',
          imageUrl: '/src/assets/images/social_creator_filming_1794991853059.jpg',
        },
        {
          id: 'sc_sms',
          category: 'Virtual SMS OTP',
          deliveryType: '10+ Countries',
          title: 'Instant Account Verification Numbers',
          shortSpec: 'Dedicated WhatsApp, Telegram, TikTok, Instagram, and OpenAI OTP routing.',
          priceLabel: '',
          imageUrl: '/src/assets/images/social_mobile_lifestyle_1794991853436.jpg',
        },
        {
          id: 'sc_analytics',
          category: 'Creator & Proxies',
          deliveryType: 'Instant Vault',
          title: 'CLiproxy, 9Proxy & Creator Suites',
          shortSpec: 'Clean residential IPs, VPN licenses, and aged creator accounts for scaling.',
          priceLabel: '',
          imageUrl: '/src/assets/images/social_workspace_creators_1794991853444.jpg',
        },
      ],
      workflowKicker: 'Simple 4-Step Workflow',
      workflowTitle: 'Fund once, deploy across every tool',
      workflowSubtitle:
        'Every service shares one Naira wallet with instant Vault credential delivery and protected SMS escrow refunds.',
      workflowSteps: [
        {
          title: '01. Create Your Account & Fund Your Wallet',
          desc: 'Register for free, open Wallet & Fund inside your user dashboard to view live funding instructions, and credit your Naira balance seamlessly.',
        },
        {
          title: '02. Virtual SMS Verification Numbers',
          desc: 'Pick your country first, search WhatsApp, Telegram, Google, OpenAI, or TikTok, and enjoy automatic instant wallet refund if cancelled before OTP arrival.',
        },
        {
          title: '03. Direct Social Media Boosting',
          desc: 'Submit your target link and quantity once — boosting orders dispatch directly to our fulfillment desk for timely delivery.',
        },
        {
          title: '04. Proxies, VPNs & Referral Rewards',
          desc: 'Unlock CLiproxy, 9Proxy, PIAVPN, and verified accounts with Login, Password & 2FA in your Vault, plus earn referral rewards on invites.',
        },
      ],
      ctaKicker: 'Instant Account Access & Live Support',
      ctaTitle: 'Ready to start scaling faster?',
      ctaSubtitle:
        'Create your free account, open Wallet & Fund inside your dashboard to top up your Naira balance, and access every growth service right away.',
      maintenanceHeadline: 'Scheduled Maintenance in Progress',
      maintenanceMessage:
        'We’re currently performing scheduled maintenance. Please check back shortly.',
      footerTagline:
        'Premium digital tools marketplace — virtual SMS verification numbers, social media boosting, proxies, VPNs, and verified accounts with instant delivery and secure wallet payments.',
      footerBgColor: '#132E63',
      smtpHost: '',
      smtpPort: 587,
      smtpUser: '',
      smtpPass: '',
      smtpFrom: '',
      resendApiKey: '',
    },
    users: [adminUser],
    pendingSignups: [],
    smsCountries: [
      { id: 'cnt_us', name: 'United States', code: 'US', dialCode: '+1', multiplier: 1.0, active: true },
      { id: 'cnt_uk', name: 'United Kingdom', code: 'GB', dialCode: '+44', multiplier: 1.15, active: true },
      { id: 'cnt_ng', name: 'Nigeria', code: 'NG', dialCode: '+234', multiplier: 0.75, active: true },
      { id: 'cnt_ca', name: 'Canada', code: 'CA', dialCode: '+1', multiplier: 1.05, active: true },
      { id: 'cnt_de', name: 'Germany', code: 'DE', dialCode: '+49', multiplier: 1.25, active: true },
      { id: 'cnt_fr', name: 'France', code: 'FR', dialCode: '+33', multiplier: 1.2, active: true },
      { id: 'cnt_nl', name: 'Netherlands', code: 'NL', dialCode: '+31', multiplier: 1.18, active: true },
      { id: 'cnt_in', name: 'India', code: 'IN', dialCode: '+91', multiplier: 0.65, active: true },
      { id: 'cnt_br', name: 'Brazil', code: 'BR', dialCode: '+55', multiplier: 0.85, active: true },
      { id: 'cnt_za', name: 'South Africa', code: 'ZA', dialCode: '+27', multiplier: 0.9, active: true },
    ],
    smsServices: [
      {
        id: 'svc_wa',
        name: 'WhatsApp',
        category: 'Messaging',
        basePrice: 1800,
        successRate: 98.4,
        stock: 1840,
        active: true,
        sampleTemplate: 'Your WhatsApp code is: {{CODE}}. Never share this code with anyone.',
      },
      {
        id: 'svc_tg',
        name: 'Telegram',
        category: 'Messaging',
        basePrice: 1400,
        successRate: 99.1,
        stock: 2410,
        active: true,
        sampleTemplate: 'Telegram login code: {{CODE}}. Do not give this code to anyone.',
      },
      {
        id: 'svc_go',
        name: 'Google / Gmail',
        category: 'Identity',
        basePrice: 1200,
        successRate: 97.2,
        stock: 3120,
        active: true,
        sampleTemplate: 'G-{{CODE}} is your Google verification code. Valid for 10 minutes.',
      },
      {
        id: 'svc_ig',
        name: 'Instagram',
        category: 'Social',
        basePrice: 1050,
        successRate: 98.8,
        stock: 2950,
        active: true,
        sampleTemplate: "{{CODE}} is your Instagram code. Don't share it.",
      },
      {
        id: 'svc_tt',
        name: 'TikTok',
        category: 'Social',
        basePrice: 950,
        successRate: 98.1,
        stock: 2210,
        active: true,
        sampleTemplate: '[TikTok] {{CODE}} is your verification code, valid for 5 minutes.',
      },
      {
        id: 'svc_oa',
        name: 'OpenAI / ChatGPT',
        category: 'Developer & AI',
        basePrice: 1650,
        successRate: 99.3,
        stock: 1620,
        active: true,
        sampleTemplate: 'Your OpenAI verification code is: {{CODE}}',
      },
      {
        id: 'svc_dc',
        name: 'Discord',
        category: 'Community',
        basePrice: 900,
        successRate: 99.0,
        stock: 1980,
        active: true,
        sampleTemplate: 'Your Discord security verification code is {{CODE}}.',
      },
      {
        id: 'svc_x',
        name: 'X (Twitter)',
        category: 'Social',
        basePrice: 1150,
        successRate: 96.9,
        stock: 1440,
        active: true,
        sampleTemplate: 'Your X confirmation code is {{CODE}}.',
      },
    ],
    smsPool: [],
    smsOrders: [],
    boostingServices: [
      {
        id: 'bst_ig_fol',
        platform: 'Instagram',
        category: 'Followers',
        name: 'Instagram Global Real-Look Followers (High Retention)',
        ratePer1k: 4500,
        minQty: 100,
        maxQty: 100000,
        speedLabel: '15K / day',
        refillPolicy: '30-Day Refill',
        active: true,
      },
      {
        id: 'bst_ig_lik',
        platform: 'Instagram',
        category: 'Likes',
        name: 'Instagram Instant Engagement Likes',
        ratePer1k: 1350,
        minQty: 50,
        maxQty: 50000,
        speedLabel: 'Instant · 25K/hr',
        refillPolicy: '30-Day Refill',
        active: true,
      },
      {
        id: 'bst_ig_vue',
        platform: 'Instagram',
        category: 'Views',
        name: 'Instagram Reels High-Reach Views',
        ratePer1k: 800,
        minQty: 500,
        maxQty: 500000,
        speedLabel: '50K / day',
        refillPolicy: 'No Refill',
        active: true,
      },
      {
        id: 'bst_tt_fol',
        platform: 'TikTok',
        category: 'Followers',
        name: 'TikTok Creator Followers (Organic Velocity)',
        ratePer1k: 6500,
        minQty: 100,
        maxQty: 50000,
        speedLabel: '8K / day',
        refillPolicy: '30-Day Refill',
        active: true,
      },
      {
        id: 'bst_tt_lik',
        platform: 'TikTok',
        category: 'Likes',
        name: 'TikTok Post Likes (Fast Start)',
        ratePer1k: 1600,
        minQty: 100,
        maxQty: 100000,
        speedLabel: '20K / day',
        refillPolicy: '30-Day Refill',
        active: true,
      },
      {
        id: 'bst_tt_vue',
        platform: 'TikTok',
        category: 'Views',
        name: 'TikTok FYP Discovery Views',
        ratePer1k: 550,
        minQty: 1000,
        maxQty: 1000000,
        speedLabel: 'Instant · 100K/day',
        refillPolicy: 'Lifetime Guarantee',
        active: true,
      },
    ],
    boostingOrders: [],
    marketplaceCategories: [
      { id: 'cat_proxies', name: 'Proxies', description: 'Clean residential & ISP proxy packs' },
      { id: 'cat_vpns', name: 'VPNs', description: 'Dedicated encrypted VPN licenses' },
      { id: 'cat_accounts', name: 'Creator Accounts', description: 'Aged and verified social profiles' },
      { id: 'cat_bots', name: 'Automation Bots', description: 'Growth & workflow automation tools' },
    ],
    marketplaceListings: [
      {
        id: 'mkt_cliproxy_30',
        title: '30IPS CLIPROXY',
        category: 'Proxies',
        popularTag: 'Proxy',
        shortSpec: '30 Clean Residential IPs · High Speed SOCKS5/HTTP',
        description:
          '30 dedicated clean residential proxy IPs from CLiproxy with full country targeting and instant vault key delivery.',
        buyWarning:
          'Important: Redeem your CLiproxy key on dashboard.cliproxy.io immediately. Keys are single-use and non-refundable once revealed in your Vault.',
        features: [
          '30 Residential IP endpoints',
          'SOCKS5 & HTTP protocol support',
          'Instant API & Vault activation key',
          '99.9% route uptime',
        ],
        price: 14500,
        stock: 35,
        deliveryType: 'Automated Key',
        imageUrl: '/src/assets/images/marketplace_proxies_security_1794869407993.jpg',
        logoUrl: '',
        bounceLogo: false,
        credentialTemplate:
          'CLiproxy Key (30 IPs): CLI-30IP-{{KEY4}}-{{KEY4}}-{{RAND4}} | Portal: dashboard.cliproxy.io',
        stockKeys: [],
        soldCount: 18,
        active: true,
      },
      {
        id: 'mkt_9proxy_5',
        title: '5IPS 9PROXY',
        category: 'Proxies',
        popularTag: 'Proxy',
        shortSpec: '5 Clean Residential IPs · Lifetime Non-Expiring Credits',
        description:
          '5 residential proxy IPs via 9Proxy desktop & mobile client. Ideal for social account management and ad verification.',
        buyWarning:
          'Warning: Do not share your 9Proxy redeem code. Once opened in your Orders/Vault, replacement is only covered for invalid codes.',
        features: [
          '5 Dedicated Residential IPs',
          'No bandwidth cap per IP',
          'Windows, macOS & Linux app compatible',
          'Instant Vault key',
        ],
        price: 2800,
        stock: 60,
        deliveryType: 'Automated Key',
        imageUrl: '/src/assets/images/marketplace_proxies_security_1794869407993.jpg',
        logoUrl: '',
        bounceLogo: false,
        credentialTemplate: '9Proxy Redeem Code (5 IPs): 9PRX-5IP-{{KEY4}}-{{KEY4}}-{{RAND4}}',
        stockKeys: [],
        soldCount: 42,
        active: true,
      },
      {
        id: 'mkt_9proxy_10',
        title: '10IPS 9PROXY',
        category: 'Proxies',
        popularTag: 'Proxy',
        shortSpec: '10 Clean Residential IPs · Multi-Region Targeting',
        description:
          '10 clean residential IPs on 9Proxy network with city and ISP level selection.',
        buyWarning:
          'Notice: Redeem directly inside the official 9Proxy desktop/mobile client. Verify proxy compatibility before checkout.',
        features: [
          '10 Residential IPs',
          'ZIP & ISP targeting',
          'Zero expiry until used',
          'Instant Vault delivery',
        ],
        price: 5400,
        stock: 44,
        deliveryType: 'Automated Key',
        imageUrl: '/src/assets/images/marketplace_proxies_security_1794869407993.jpg',
        logoUrl: '',
        bounceLogo: false,
        credentialTemplate: '9Proxy Redeem Code (10 IPs): 9PRX-10IP-{{KEY4}}-{{KEY4}}-{{RAND4}}',
        stockKeys: [],
        soldCount: 31,
        active: true,
      },
      {
        id: 'mkt_9proxy_25',
        title: '25IPS 9PROXY',
        category: 'Proxies',
        popularTag: 'Proxy',
        shortSpec: '25 Clean Residential IPs · Agency Bundle',
        description:
          '25 high-trust residential proxy IPs engineered for agencies running multiple social accounts safely.',
        buyWarning:
          'Agency Notice: Keep your 25IP key confidential. All sales are final upon instant credential generation.',
        features: [
          '25 Clean Residential IPs',
          'Dedicated SOCKS5 forwarding',
          'Instant Vault activation code',
          'Priority replacement warranty',
        ],
        price: 12200,
        stock: 28,
        deliveryType: 'Automated Key',
        imageUrl: '/src/assets/images/marketplace_proxies_security_1794869407993.jpg',
        logoUrl: '',
        bounceLogo: false,
        credentialTemplate: '9Proxy Redeem Code (25 IPs): 9PRX-25IP-{{KEY4}}-{{KEY4}}-{{RAND4}}',
        stockKeys: [],
        soldCount: 14,
        active: true,
      },
      {
        id: 'mkt_piavpn_pro',
        title: 'PIAVPN Dedicated 1-Year License',
        category: 'VPNs',
        popularTag: 'VPN',
        shortSpec: 'Unlimited Bandwidth · 84 Countries · 10 Devices',
        description:
          'Private Internet Access (PIAVPN) verified annual credentials with WireGuard encryption and strict no-logs policy.',
        buyWarning:
          'Important: Do not change the master billing email on shared VPN licenses. Log in on up to 2 personal devices.',
        features: [
          '365-day active subscription',
          '10 simultaneous device logins',
          'Dedicated kill switch & MACE ad-blocker',
          'Instant Vault credential delivery',
        ],
        price: 3500,
        stock: 40,
        deliveryType: 'Automated Key',
        imageUrl: '/src/assets/images/marketplace_digital_vault_1794869408342.jpg',
        logoUrl: '',
        bounceLogo: false,
        credentialTemplate:
          'PIAVPN Account | User: pia-{{RAND4}}@suredeal.vault | Pass: SD#{{KEY4}}{{RAND4}}! | Valid: 12 Months',
        stockKeys: [],
        soldCount: 23,
        active: true,
      },
      {
        id: 'mkt_creator_aged',
        title: 'Verified Aged Creator Social Bundle',
        category: 'Creator Accounts',
        popularTag: 'Facebook',
        shortSpec: '2021 Aged Profile · 2FA Backup Codes · Email Access Included',
        description:
          'Clean aged creator social profile paired with original recovery email credentials and 2FA backup keys.',
        buyWarning:
          'Security Warning: Always log in using a clean residential proxy matching the account region and update the recovery password within 30 minutes.',
        features: [
          'Original creation email included',
          'Clean trust score & zero shadowbans',
          '2FA recovery secret included',
          'Instant Vault delivery',
        ],
        price: 16000,
        stock: 15,
        deliveryType: 'Vault Credentials',
        imageUrl: '/src/assets/images/card_social_growth_studio_1794880847533.jpg',
        logoUrl: '',
        bounceLogo: false,
        credentialTemplate:
          'Account: @creator_{{RAND4}} | Pass: SdVault!{{KEY4}} | Email: recovery_{{RAND4}}@suredeal.mail | 2FA: {{KEY4}}-{{KEY4}}',
        stockKeys: [],
        soldCount: 9,
        active: true,
      },
    ],
    vaultItems: [],
    customSections: [],
    transactions: [],
    accountingRecords: [],
    visitorStats: {
      totalVisits: 0,
      recentSessions: [],
    },
    notifications: [
      {
        id: 'ntf_welcome',
        title: 'Welcome to SureDeal Store',
        message:
          'Fund your wallet via Moniepoint (7031537390 · UCHECHI BLESSING OJI) and upload your receipt for rapid verification.',
        type: 'info',
        targetUserId: 'all',
        readBy: [],
        createdAt: now,
      },
    ],
    emailLogs: [],
    tutorials: getLatestStockTutorials(now),
    tickets: [],
    adminAlerts: [],
    adminPhoneAlerts: [],
    promoCodes: [
      {
        id: 'prm_sure10',
        code: 'SURE10',
        discountType: 'percent',
        value: 10,
        uses: 0,
        maxUses: 100,
        active: true,
        createdAt: now,
      },
    ],
    auditLogs: [],
  };
}

export function mergeParsedDatabaseState(
  parsed: Partial<DatabaseState>,
  adminPasswordHash: string,
): DatabaseState {
  const defaults = createInitialDatabaseState(adminPasswordHash);
  const mergedSettings = { ...defaults.settings };
  if (parsed.settings) {
    for (const [key, value] of Object.entries(parsed.settings)) {
      if (value !== undefined) {
        (mergedSettings as Record<string, unknown>)[key] = value;
      }
    }
  }
  if (!parsed.settings?.brandMigratedV3 || mergedSettings.siteName === 'Ultimate Tech App') {
    if (!mergedSettings.siteName || mergedSettings.siteName === 'Ultimate Tech App') {
      mergedSettings.siteName = 'SureDeal Store';
    }
    if (mergedSettings.pinnedTickerText?.includes('Ultimate Tech App')) {
      mergedSettings.pinnedTickerText = mergedSettings.pinnedTickerText.replace(
        /Ultimate Tech App/g,
        'SureDeal Store',
      );
    }
    if (mergedSettings.communityChannelTitle === 'Ultimate Tech App News') {
      mergedSettings.communityChannelTitle = 'SureDeal Store News';
    }
    mergedSettings.brandMigratedV2 = true;
    mergedSettings.brandMigratedV3 = true;
  }

  const scrubBrand = (val: unknown): string =>
    typeof val === 'string' ? val.replace(/Ultimate Tech App/gi, 'SureDeal Store') : '';

  const scrubWhatsappCodeText = (val: unknown): string =>
    typeof val === 'string'
      ? val.replace(/Your WhatsApp Business code(?:\s+is)?:?/gi, 'Your WhatsApp code is:')
      : '';

  if (typeof mergedSettings.walletPageSubtitle === 'string') {
    mergedSettings.walletPageSubtitle = mergedSettings.walletPageSubtitle
      .replace(/instant AI\s*&\s*Team verification/gi, 'instant Team verification')
      .replace(/instant AI verification/gi, 'instant Team verification')
      .replace(/\bAI verification\b/gi, 'Team verification');
  }

  const users = parsed.users ?? defaults.users;
  const userById = new Map(users.map((u) => [u.id, u]));
  const transactions = parsed.transactions ?? defaults.transactions;
  const smsServices = (parsed.smsServices ?? defaults.smsServices).map((svc) => ({
    ...svc,
    sampleTemplate: scrubWhatsappCodeText(svc.sampleTemplate),
  }));
  const smsOrders = (parsed.smsOrders ?? defaults.smsOrders).map((ord) => ({
    ...ord,
    smsText: ord.smsText ? scrubWhatsappCodeText(ord.smsText) : ord.smsText,
  }));
  const boostingOrders = parsed.boostingOrders ?? defaults.boostingOrders;
  const vaultItems = parsed.vaultItems ?? defaults.vaultItems;
  const migratedNotifications = (parsed.notifications ?? defaults.notifications).map((n) => ({
    ...n,
    title: scrubBrand(n.title),
    message: scrubBrand(n.message),
  }));
  const [defaultWalletTut, defaultSmsTut] = getLatestStockTutorials(new Date().toISOString());
  const migratedTutorials = (parsed.tutorials ?? defaults.tutorials).map((t) => {
    const rawTitle = scrubBrand(t.title);
    const rawSummary = scrubBrand(t.summary).replace(/automated AI inspection/gi, 'Team inspection');
    const rawContent = scrubBrand(t.content).replace(/automated AI inspection/gi, 'Team inspection');
    const combinedLower = `${rawTitle} ${rawSummary} ${rawContent}`.toLowerCase();
    // Upgrade legacy stock funding & SMS tutorials to the latest Payrep MFB & Buy Number flows
    if (
      t.id === 'tut_moniepoint' ||
      (combinedLower.includes('moniepoint') && (combinedLower.includes('7031537390') || combinedLower.includes('uchechi')))
    ) {
      return {
        ...t,
        ...defaultWalletTut,
        id: t.id,
        createdAt: t.createdAt || defaultWalletTut.createdAt,
      };
    }
    if (
      t.id === 'tut_sms_otp' ||
      combinedLower.includes('click rent virtual number') ||
      combinedLower.includes('renting virtual sms numbers') ||
      combinedLower.includes('navigate to sms numbers in your workspace')
    ) {
      return {
        ...t,
        ...defaultSmsTut,
        id: t.id,
        createdAt: t.createdAt || defaultSmsTut.createdAt,
      };
    }
    return {
      ...t,
      title: rawTitle,
      summary: rawSummary,
      content: rawContent,
    };
  });

  // Backfill immutable accounting archive once if upgrading from a store without accountingRecords
  let accountingRecords = Array.isArray(parsed.accountingRecords) ? parsed.accountingRecords : [];
  if (
    accountingRecords.length === 0 &&
    (transactions.length > 0 || smsOrders.length > 0 || boostingOrders.length > 0 || vaultItems.length > 0)
  ) {
    const backfilled: DatabaseState['accountingRecords'] = [];
    for (const t of transactions) {
      backfilled.push({
        id: `acc_${t.id}`,
        kind: 'transaction',
        sourceId: t.id,
        category: t.type,
        userId: t.userId,
        userName: t.userName,
        userEmail: t.userEmail,
        title: `${t.type.replace(/_/g, ' ').toUpperCase()}`,
        detail: t.description,
        amount: t.amount,
        status: t.status,
        createdAt: t.createdAt,
      });
    }
    for (const v of vaultItems) {
      const buyer = userById.get(v.userId);
      backfilled.push({
        id: `acc_${v.id}`,
        kind: 'order',
        sourceId: v.id,
        category: v.sourceType === 'section' ? 'Custom Section' : 'Marketplace',
        userId: v.userId,
        userName: v.buyerName || buyer?.name || 'User',
        userEmail: v.buyerEmail || buyer?.email || 'Unknown user',
        title: v.title,
        detail: `${v.category} · ${v.deliveryType}`,
        amount: v.price,
        status: 'delivered',
        createdAt: v.createdAt,
      });
    }
    for (const s of smsOrders) {
      const u = userById.get(s.userId);
      backfilled.push({
        id: `acc_${s.id}`,
        kind: 'order',
        sourceId: s.id,
        category: 'SMS Verification',
        userId: s.userId,
        userName: u?.name || s.userEmail,
        userEmail: s.userEmail,
        title: `${s.serviceName} (${s.countryName})`,
        detail: `Number: ${s.phoneNumber}${s.otpCode ? ` · OTP: ${s.otpCode}` : ''}`,
        amount: s.price,
        status: s.status,
        createdAt: s.createdAt,
      });
    }
    for (const b of boostingOrders) {
      const u = userById.get(b.userId);
      backfilled.push({
        id: `acc_${b.id}`,
        kind: 'order',
        sourceId: b.id,
        category: 'Social Boosting',
        userId: b.userId,
        userName: u?.name || b.userEmail,
        userEmail: b.userEmail,
        title: `${b.platform} · ${b.serviceName}`,
        detail: `Qty: ${b.quantity.toLocaleString()} · Link: ${b.targetUrl}`,
        amount: b.amount,
        status: b.status,
        createdAt: b.createdAt,
      });
    }
    backfilled.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    accountingRecords = backfilled;
  }

  return {
    ...defaults,
    ...parsed,
    settings: mergedSettings,
    smsServices,
    smsOrders,
    notifications: migratedNotifications,
    tutorials: migratedTutorials,
    accountingRecords,
    visitorStats: parsed.visitorStats ?? defaults.visitorStats,
    marketplaceListings: (parsed.marketplaceListings ?? defaults.marketplaceListings).map((l) => ({
      ...l,
      buyWarning: l.buyWarning ?? '',
    })),
  };
}
