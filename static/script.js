(function () {
  'use strict';

  const STORAGE_KEY = 'tripmate_saved_trips_v1';
  const MAX_SAVED_TRIPS = 15;

  // Matched exactly to the actual images in /static/images/
  const CITIES = [
    {
      name: 'Kyoto',
      country: 'Japan',
      iata: 'KIX',
      img: '/static/images/image_1.png',
      alt: 'Quiet wooden machiya lane in Kyoto'
    },
    {
      name: 'Tokyo',
      country: 'Japan',
      iata: 'NRT',
      img: '/static/images/image_2.png',
      alt: 'Minimalist concrete and cedar cafe in Tokyo with bicycle outside'
    },
    {
      name: 'Paris',
      country: 'France',
      iata: 'CDG',
      img: '/static/images/image_7.png',
      alt: 'Corner boulangerie in Paris in morning light'
    },
    {
      name: 'Istanbul',
      country: 'Turkey',
      iata: 'IST',
      img: '/static/images/image_4.png',
      alt: 'Cobblestone Galata street looking toward the Bosphorus in Istanbul'
    },
    {
      name: 'Bangkok',
      country: 'Thailand',
      iata: 'BKK',
      img: '/static/images/image_3.png',
      alt: 'Chao Phraya riverfront and Wat Arun temple in Bangkok'
    },
    {
      name: 'Singapore',
      country: 'Singapore',
      iata: 'SIN',
      img: '/static/images/image_6.png',
      alt: 'Heritage shophouses and lush green street in Singapore'
    },
    {
      name: 'Dubai',
      country: 'UAE',
      iata: 'DXB',
      img: '/static/images/image_5.png',
      alt: 'Old sandstone courtyard and wind-tower in Dubai'
    }
  ];

  // Mirrors backend tools/flight_tool.py preferred airports
  const IATA_LOOKUP = {
    delhi: 'DEL', 'new delhi': 'DEL', mumbai: 'BOM', kolkata: 'CCU',
    chennai: 'MAA', bangalore: 'BLR', bengaluru: 'BLR', dhaka: 'DAC',
    tokyo: 'NRT', osaka: 'KIX', kyoto: 'KIX', japan: 'NRT',
    paris: 'CDG', france: 'CDG', istanbul: 'IST', turkey: 'IST',
    bangkok: 'BKK', thailand: 'BKK', singapore: 'SIN', dubai: 'DXB', uae: 'DXB',
    london: 'LHR', uk: 'LHR', 'new york': 'JFK', usa: 'JFK',
    'kuala lumpur': 'KUL', malaysia: 'KUL', doha: 'DOH', qatar: 'DOH',
    rome: 'FCO', italy: 'FCO', madrid: 'MAD', spain: 'MAD',
    frankfurt: 'FRA', germany: 'FRA', toronto: 'YYZ', canada: 'YYZ',
    sydney: 'SYD', australia: 'SYD', seoul: 'ICN', 'south korea': 'ICN',
    zurich: 'ZRH', india: 'DEL', bangladesh: 'DAC', nepal: 'KTM',
    indonesia: 'CGK', china: 'PEK', 'saudi arabia': 'JED'
  };

  // State
  let currentCityIndex = 0;
  let days = 7;
  let activeBudget = 'Balanced';
  let activeThreadId = null;
  let currentTrip = null;
  let activeAbortController = null;
  let loadingTimers = [];
  let elapsedInterval = null;
  let lastSubmitPayload = null;
  let allDaysExpanded = false;

  // DOM References
  const viewHome = document.getElementById('view-home');
  const viewLoading = document.getElementById('view-loading');
  const viewResults = document.getElementById('view-results');
  const siteFooter = document.getElementById('site-footer');

  const brandHomeLink = document.getElementById('brand-home-link');
  const topbarDivider = document.getElementById('topbar-divider');
  const activeTripPill = document.getElementById('active-trip-pill');
  const activeTripPillText = document.getElementById('active-trip-pill-text');
  const savedTripsBtn = document.getElementById('saved-trips-btn');
  const savedCountBadge = document.getElementById('saved-count-badge');
  const newTripBtn = document.getElementById('new-trip-btn');

  const errorBannerWrap = document.getElementById('error-banner-wrap');
  const errorBannerTitle = document.getElementById('error-banner-title');
  const errorBannerMsg = document.getElementById('error-banner-msg');
  const errorDismissBtn = document.getElementById('error-dismiss-btn');
  const errorRetryBtn = document.getElementById('error-retry-btn');

  // Composer DOM
  const form = document.getElementById('trip-composer-form');
  const originInput = document.getElementById('origin-input');
  const originIata = document.getElementById('origin-iata');
  const destInput = document.getElementById('destination-input');
  const destIata = document.getElementById('destination-iata');
  const swapBtn = document.getElementById('swap-route-btn');
  const daysMinus = document.getElementById('days-minus');
  const daysPlus = document.getElementById('days-plus');
  const daysLabel = document.getElementById('days-label');
  const budgetPills = document.querySelectorAll('.budget-pill');
  const notesInput = document.getElementById('trip-notes');
  const quickPills = document.querySelectorAll('.quick-city-pill');
  const destCards = document.querySelectorAll('.destination-card');
  const buildBtn = document.getElementById('build-itinerary-btn');

  // Hero photo DOM
  const heroPhoto = document.getElementById('hero-photo');
  const heroCityLabel = document.getElementById('hero-city-label');
  const heroCityIata = document.getElementById('hero-city-iata');
  const photoCounter = document.getElementById('photo-counter');
  const photoPrev = document.getElementById('photo-prev');
  const photoNext = document.getElementById('photo-next');

  // Loading DOM
  const loadingRouteTitle = document.getElementById('loading-route-title');
  const loadingElapsed = document.getElementById('loading-elapsed');
  const pipelineStepEls = document.querySelectorAll('.pipeline-step');
  const cancelLoadingBtn = document.getElementById('cancel-loading-btn');

  // Results DOM
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tripSections = document.querySelectorAll('.trip-section');
  const statusFlightsCount = document.getElementById('status-flights-count');
  const statusHotelsCount = document.getElementById('status-hotels-count');
  const statusDaysCount = document.getElementById('status-days-count');
  const statusBriefLabel = document.getElementById('status-brief-label');
  const refinementStatus = document.getElementById('refinement-status');
  const saveCurrentTripBtn = document.getElementById('save-current-trip-btn');
  const copyBriefBtn = document.getElementById('copy-brief-btn');
  const printBriefBtn = document.getElementById('print-brief-btn');

  // HITL & Supervisor DOM
  const hitlReviewSection = document.getElementById('hitl-review-section');
  const hitlApprovalMsg = document.getElementById('hitl-approval-msg');
  const hitlSupervisorBox = document.getElementById('hitl-supervisor-box');
  const hitlAgentsList = document.getElementById('hitl-agents-list');
  const hitlReasoningText = document.getElementById('hitl-reasoning-text');
  const hitlFeedbackInput = document.getElementById('hitl-feedback-input');
  const hitlApproveBtn = document.getElementById('hitl-approve-btn');
  const hitlReviseBtn = document.getElementById('hitl-revise-btn');
  const supervisorMetaStrip = document.getElementById('supervisor-meta-strip');

  const summaryKicker = document.getElementById('summary-kicker');
  const summaryHeadline = document.getElementById('summary-headline');
  const summaryBody = document.getElementById('summary-body');
  const summaryMetaRoute = document.getElementById('summary-meta-route');
  const summaryMetaDuration = document.getElementById('summary-meta-duration');
  const summaryMetaBudget = document.getElementById('summary-meta-budget');
  const summaryMetaCalls = document.getElementById('summary-meta-calls');

  const flightsSectionMeta = document.getElementById('flights-section-meta');
  const flightsContainer = document.getElementById('flights-container');
  const hotelsSectionMeta = document.getElementById('hotels-section-meta');
  const hotelsContainer = document.getElementById('hotels-container');
  const toggleAllDaysBtn = document.getElementById('toggle-all-days');
  const itineraryContainer = document.getElementById('itinerary-container');
  const budgetContainer = document.getElementById('budget-container');
  const recommendationsContainer = document.getElementById('recommendations-container');
  const briefThreadId = document.getElementById('brief-thread-id');
  const fullBriefContainer = document.getElementById('full-brief-container');

  const refineBarWrap = document.getElementById('refine-bar-wrap');
  const refineForm = document.getElementById('refine-form');
  const refineInput = document.getElementById('refine-input');
  const refineSubmitBtn = document.getElementById('refine-submit-btn');

  // Saved Drawer DOM
  const savedDrawerBackdrop = document.getElementById('saved-drawer-backdrop');
  const savedDrawerList = document.getElementById('saved-drawer-list');
  const closeSavedDrawerBtn = document.getElementById('close-saved-drawer');

  // =========================
  // Utilities & Safe Rendering
  // =========================

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    const trimmed = String(url || '').trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return '';
  }

  function inferIata(cityName, fallback) {
    const raw = String(cityName || '').trim();
    if (!raw) return fallback;
    if (/^[A-Za-z]{3}$/.test(raw)) return raw.toUpperCase();
    const key = raw.toLowerCase();
    if (IATA_LOOKUP[key]) return IATA_LOOKUP[key];
    const clean = raw.replace(/[^a-zA-Z]/g, '').toUpperCase();
    return clean.length >= 3 ? clean.slice(0, 3) : fallback;
  }

  function formatInlineMarkdown(text) {
    let out = escapeHtml(text);
    const linkTokens = [];
    // Links: [label](url) — tokenize so bare URL pass never double-wraps URL labels
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
      const idx = linkTokens.length;
      linkTokens.push(`<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
      return `\u0000LINK${idx}\u0000`;
    });
    // Bare URLs not already inside markdown links
    out = out.replace(/(^|[\s(>])(https?:\/\/[^\s<)]+)/g, (_, prefix, url) => {
      const clean = url.replace(/[.,;]+$/, '');
      const trail = url.slice(clean.length);
      return `${prefix}<a href="${escapeHtml(clean)}" target="_blank" rel="noopener noreferrer">${clean}</a>${trail}`;
    });
    // Restore markdown links
    out = out.replace(/\u0000LINK(\d+)\u0000/g, (_, idx) => linkTokens[Number(idx)] || '');
    // Inline code
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Bold
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    // Italic
    out = out.replace(/(^|[^\*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    return out;
  }

  function renderMarkdown(raw) {
    const text = String(raw || '').replace(/\r\n/g, '\n').trim();
    if (!text) return '<p class="text-muted">No details provided.</p>';

    const lines = text.split('\n');
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Horizontal rule
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        html.push('<hr>');
        i++;
        continue;
      }

      // Heading
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        html.push(`<h${level}>${formatInlineMarkdown(headingMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // Markdown table
      if (trimmed.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
        const parseRow = (row) =>
          row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

        const headers = parseRow(trimmed);
        i += 2; // skip header + separator
        const rows = [];
        while (i < lines.length && lines[i].trim().includes('|')) {
          rows.push(parseRow(lines[i]));
          i++;
        }

        const thead = `<thead><tr>${headers.map((h) => `<th>${formatInlineMarkdown(h)}</th>`).join('')}</tr></thead>`;
        const tbody = `<tbody>${rows
          .map((r) => `<tr>${r.map((c) => `<td>${formatInlineMarkdown(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody>`;
        html.push(`<div class="prose-table-wrap"><table>${thead}${tbody}</table></div>`);
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        html.push(`<blockquote>${quoteLines.map(formatInlineMarkdown).join('<br>')}</blockquote>`);
        continue;
      }

      // Unordered list
      if (/^[-*•]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
          i++;
        }
        html.push(`<ul>${items.map((it) => `<li>${formatInlineMarkdown(it)}</li>`).join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\d+[.)]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
          i++;
        }
        html.push(`<ol>${items.map((it) => `<li>${formatInlineMarkdown(it)}</li>`).join('')}</ol>`);
        continue;
      }

      // Paragraph
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4})\s+/.test(lines[i].trim()) &&
        !/^[-*•]\s+/.test(lines[i].trim()) &&
        !/^\d+[.)]\s+/.test(lines[i].trim()) &&
        !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith('>')
      ) {
        if (
          lines[i].includes('|') &&
          i + 1 < lines.length &&
          /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])
        ) {
          break;
        }
        paraLines.push(lines[i].trim());
        i++;
      }
      html.push(`<p>${paraLines.map(formatInlineMarkdown).join('<br>')}</p>`);
    }

    return html.join('');
  }

  function formatTimestamp(ts) {
    try {
      return new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(ts));
    } catch {
      return 'Recently';
    }
  }

  function formatFlightTime(isoStr) {
    if (!isoStr || isoStr === 'Unknown') return '—';
    const match = String(isoStr).match(/T(\d{2}:\d{2})/);
    if (match) return match[1];
    const d = new Date(isoStr);
    if (!Number.isNaN(d.getTime())) {
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    return isoStr.length > 10 ? isoStr.slice(0, 10) : isoStr;
  }

  function getDomainLabel(url) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      return host;
    } catch {
      return 'Web source';
    }
  }

  // =========================
  // Backend Response Parsers
  // =========================

  function parseFlights(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return { header: '', flights: [], notice: 'No live flight data was returned.' };

    const blocks = text.split(/\n-{3,}\n/).map((b) => b.trim()).filter(Boolean);
    const flights = [];
    let header = '';

    for (const block of blocks) {
      if (!/Airline:/i.test(block)) {
        if (!header) header = block;
        continue;
      }

      const lines = block.split('\n');
      const f = {
        airline: 'Unknown airline',
        flight: '—',
        status: 'scheduled',
        dep: { airport: '', iata: '—', terminal: 'N/A', gate: 'N/A', scheduled: '—', delay: 'N/A' },
        arr: { airport: '', iata: '—', terminal: 'N/A', gate: 'N/A', scheduled: '—', delay: 'N/A' }
      };

      let section = null;
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        if (/^Live flights/i.test(line) && !header) {
          header = line;
          continue;
        }
        if (/^Departure:/i.test(line)) { section = 'dep'; continue; }
        if (/^Arrival:/i.test(line)) { section = 'arr'; continue; }

        const kv = line.replace(/^-\s*/, '').match(/^([A-Za-z]+):\s*(.*)$/);
        if (!kv) continue;
        const key = kv[1].toLowerCase();
        const val = kv[2].trim();

        if (!section) {
          if (key === 'airline') f.airline = val;
          else if (key === 'flight') f.flight = val;
          else if (key === 'status') f.status = val;
        } else {
          if (key in f[section]) f[section][key] = val;
        }
      }

      flights.push(f);
    }

    if (flights.length === 0) {
      return { header, flights: [], notice: text };
    }
    return { header, flights, notice: '' };
  }

  function parseHotels(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return [];

    const chunks = text.split(/\n\s*\n/).map((c) => c.trim()).filter(Boolean);
    const hotels = [];

    for (const chunk of chunks) {
      const m = chunk.match(/^\d+\.\s*\*\*(.+?)\*\*\s*\n\s*(https?:\/\/\S+)\s*(?:\n\s*([\s\S]+))?$/);
      if (m) {
        hotels.push({
          title: m[1].trim(),
          url: m[2].trim(),
          snippet: (m[3] || '').replace(/\s+/g, ' ').trim()
        });
      }
    }
    return hotels;
  }

  function parseAnswerSections(answerText) {
    const text = String(answerText || '').replace(/\r\n/g, '\n').trim();
    const sections = {
      summary: '',
      flights: '',
      hotels: '',
      weather: '',
      itinerary: '',
      budget: '',
      recommendations: ''
    };
    if (!text) return sections;

    // Match headings like "## 1. Trip Summary", "## 1️⃣ Trip Summary", "### Trip Summary", "**1. Trip Summary**"
    const headingRegex = /^(?:#{1,4}\s*|\*\*\s*)?(?:\d+[\uFE0F\u20E3.)]*\s*)?(Trip Summary|Flight Information|Flights?|Hotel Suggestions|Stays?|Hotels?|Weather(?: Information)?|Day-by-Day Itinerary|Itinerary|Estimated Budget|Budget Breakdown|Budget|Final Recommendations|Recommendations)(?:\s*\*\*)?\s*:?\s*$/gim;

    const matches = [];
    let m;
    while ((m = headingRegex.exec(text)) !== null) {
      matches.push({
        label: m[1].toLowerCase(),
        start: m.index,
        contentStart: m.index + m[0].length
      });
    }

    if (matches.length === 0) {
      sections.summary = text;
      return sections;
    }

    // Any lead text before first heading belongs to summary
    const lead = text.slice(0, matches[0].start).trim();
    if (lead) sections.summary = lead;

    for (let i = 0; i < matches.length; i++) {
      const curr = matches[i];
      const next = matches[i + 1];
      const body = text.slice(curr.contentStart, next ? next.start : text.length).trim();
      const label = curr.label;

      if (label.includes('summary')) {
        sections.summary = sections.summary ? `${sections.summary}\n\n${body}` : body;
      } else if (label.includes('flight')) {
        sections.flights = body;
      } else if (label.includes('hotel') || label.includes('stay')) {
        sections.hotels = body;
      } else if (label.includes('weather') || label.includes('forecast')) {
        sections.weather = body;
      } else if (label.includes('itinerary')) {
        sections.itinerary = body;
      } else if (label.includes('budget')) {
        sections.budget = body;
      } else if (label.includes('recommend')) {
        sections.recommendations = body;
      }
    }

    return sections;
  }

  function parseItineraryDays(rawText) {
    const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
    if (!text) return [];

    // Split on headings like "### Day 1: Arrival", "**Day 1 – Arrival**", "Day 1: Arrival"
    const dayRegex = /^(?:#{1,4}\s*|\*\*\s*)?Day\s*(\d{1,2})\s*[:\-–—.]?\s*([^\n*]*?)(?:\s*\*\*)?\s*$/gim;
    const matches = [];
    let m;
    while ((m = dayRegex.exec(text)) !== null) {
      matches.push({
        num: Number(m[1]),
        title: m[2].replace(/\*\*/g, '').replace(/^[:\-–—\s]+/, '').trim(),
        start: m.index,
        contentStart: m.index + m[0].length
      });
    }

    if (matches.length === 0) return [];

    return matches.map((curr, idx) => {
      const next = matches[idx + 1];
      const body = text.slice(curr.contentStart, next ? next.start : text.length).trim();
      return {
        num: curr.num,
        title: curr.title || `Day ${curr.num} Plan`,
        body,
        slots: parseDaySlots(body)
      };
    });
  }

  function parseDaySlots(dayBody) {
    const lines = String(dayBody || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const slots = [];
    const slotRegex = /^(?:[-*•]\s*)?(?:\*\*)?(Morning|Afternoon|Evening|Night|Breakfast|Lunch|Dinner|Late Afternoon)(?:\*\*)?\s*[:\-–—]\s*(.+)$/i;

    for (const line of lines) {
      const m = line.match(slotRegex);
      if (m) {
        slots.push({ label: m[1].toUpperCase(), text: m[2].trim() });
      }
    }
    return slots.length >= 2 ? slots : [];
  }

  function parseBudgetTable(rawText) {
    const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
    if (!text) return [];

    const lines = text.split('\n');
    const rows = [];

    // Try markdown table first
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line.startsWith('|') && !line.includes('|')) continue;
      if (/^\|?[\s:|-]+\|[\s:|-]*$/.test(line)) continue;
      const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      if (cells.length >= 2) {
        const firstLow = cells[0].toLowerCase().replace(/\*/g, '');
        if (firstLow === 'category' || firstLow === 'item' || firstLow === 'expense') continue;
        const label = cells[0].replace(/\*\*/g, '');
        const amount = cells[cells.length - 1].replace(/\*\*/g, '');
        const isTotal = /total|grand total/i.test(label);
        rows.push({ label, amount, isTotal });
      }
    }

    if (rows.length >= 2) return rows;

    // Fallback: bullet lines like "- Accommodation: $600"
    for (const rawLine of lines) {
      const line = rawLine.trim();
      const m = line.match(/^[-*•]\s*\*{0,2}([^:*]+?)\*{0,2}\s*:\s*\*{0,2}(.+?)\*{0,2}$/);
      if (m && /[\d$€£¥₹]|free|varies|tbd/i.test(m[2])) {
        const label = m[1].trim();
        const amount = m[2].trim();
        rows.push({ label, amount, isTotal: /\btotal\b/i.test(label) });
      }
    }
    return rows.length >= 2 ? rows : [];
  }

  // =========================
  // View Switching
  // =========================

  function showView(name) {
    viewHome.hidden = name !== 'home';
    viewLoading.hidden = name !== 'loading';
    viewResults.hidden = name !== 'results';
    siteFooter.hidden = name === 'results';

    const showTripPill = name === 'results' && currentTrip;
    topbarDivider.hidden = !showTripPill;
    activeTripPill.hidden = !showTripPill;
    if (showTripPill) {
      activeTripPillText.textContent = `${currentTrip.originIata} → ${currentTrip.destIata} · ${currentTrip.days} ${currentTrip.days === 1 ? 'day' : 'days'}`;
    }
  }

  function showError(message, title = 'Unable to complete trip request') {
    if (errorBannerTitle) {
      errorBannerTitle.textContent = title;
    }
    errorBannerMsg.textContent = message || 'Something went wrong while calling the travel planner.';
    errorBannerWrap.hidden = false;
  }

  function hideError() {
    errorBannerWrap.hidden = true;
  }

  // =========================
  // Hero & Composer Logic
  // =========================

  function setHeroCity(index, updateDestinationInput = true) {
    currentCityIndex = (index + CITIES.length) % CITIES.length;
    const city = CITIES[currentCityIndex];

    heroPhoto.style.opacity = '0.25';
    setTimeout(() => {
      heroPhoto.src = city.img;
      heroPhoto.alt = city.alt;
      heroPhoto.style.opacity = '1';
    }, 120);

    heroCityLabel.textContent = `${city.name}, ${city.country}`;
    heroCityIata.textContent = city.iata;
    photoCounter.textContent = `${currentCityIndex + 1} / ${CITIES.length}`;

    if (updateDestinationInput) {
      destInput.value = city.name;
      destIata.textContent = city.iata;
    }

    quickPills.forEach((pill) => {
      const isActive = pill.dataset.city === city.name;
      pill.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      pill.classList.toggle('is-active', isActive);
    });
  }

  function syncQuickPillToInput() {
    const val = destInput.value.trim().toLowerCase();
    const idx = CITIES.findIndex((c) => c.name.toLowerCase() === val);
    quickPills.forEach((pill) => {
      const isActive = pill.dataset.city.toLowerCase() === val;
      pill.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      pill.classList.toggle('is-active', isActive);
    });
    if (idx !== -1 && idx !== currentCityIndex) {
      setHeroCity(idx, false);
    }
  }

  function buildPromptFromComposer() {
    const origin = originInput.value.trim();
    const dest = destInput.value.trim();
    const notes = notesInput.value.trim();

    if (!dest && !notes) return '';

    const parts = [];
    if (dest && origin) {
      parts.push(`Plan a ${days}-day trip from ${origin} to ${dest} with a ${activeBudget.toLowerCase()} budget.`);
    } else if (dest) {
      parts.push(`Plan a ${days}-day trip to ${dest} with a ${activeBudget.toLowerCase()} budget.`);
    }

    if (notes) {
      parts.push(notes);
    }

    return parts.join(' ');
  }

  // =========================
  // Loading Pipeline Animation
  // =========================

  function startLoadingPipeline(titleText) {
    stopLoadingPipeline();
    loadingRouteTitle.textContent = titleText || 'Building your trip brief';
    loadingElapsed.textContent = '0s elapsed';

    pipelineStepEls.forEach((el, idx) => {
      el.classList.remove('is-active', 'is-done');
      const status = el.querySelector('.pipeline-step-status');
      const indicator = el.querySelector('.pipeline-indicator');
      indicator.textContent = '';
      if (idx === 0) {
        el.classList.add('is-active');
        status.textContent = 'In progress';
      } else {
        status.textContent = 'Waiting';
      }
    });

    const startedAt = Date.now();
    elapsedInterval = setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      loadingElapsed.textContent = `${sec}s elapsed`;
    }, 1000);

    // Gentle staged visual progress while waiting for the LangGraph API response
    const milestones = [
      { delay: 2200, done: 0, active: 1 },
      { delay: 5000, done: 1, active: 2 },
      { delay: 7800, done: 2, active: 3 },
      { delay: 11500, done: 3, active: 4 }
    ];

    milestones.forEach(({ delay, done, active }) => {
      const t = setTimeout(() => {
        const doneEl = pipelineStepEls[done];
        const activeEl = pipelineStepEls[active];
        if (doneEl) {
          doneEl.classList.remove('is-active');
          doneEl.classList.add('is-done');
          doneEl.querySelector('.pipeline-indicator').textContent = '✓';
          doneEl.querySelector('.pipeline-step-status').textContent = 'Done';
        }
        if (activeEl) {
          activeEl.classList.add('is-active');
          activeEl.querySelector('.pipeline-step-status').textContent = 'In progress';
        }
      }, delay);
      loadingTimers.push(t);
    });
  }

  function stopLoadingPipeline() {
    loadingTimers.forEach((t) => clearTimeout(t));
    loadingTimers = [];
    if (elapsedInterval) {
      clearInterval(elapsedInterval);
      elapsedInterval = null;
    }
  }

  // =========================
  // Rendering Trip Workspace
  // =========================

  function renderFlightStatusBadge(statusRaw) {
    const status = String(statusRaw || 'scheduled').toLowerCase();
    let cls = 'is-scheduled';
    let label = status.charAt(0).toUpperCase() + status.slice(1);

    if (/active|landed|on[\s-]?time/.test(status)) {
      cls = 'is-ontime';
      if (status === 'active') label = 'On Time';
    } else if (/delay|cancel|divert/.test(status)) {
      cls = 'is-delayed';
    } else if (/sched/.test(status)) {
      cls = 'is-scheduled';
      label = 'Scheduled';
    }

    return `<span class="status-badge ${cls}"><span class="status-badge-dot" aria-hidden="true"></span><span>${escapeHtml(label)}</span></span>`;
  }

  function renderFlights(rawFlightText) {
    const parsed = parseFlights(rawFlightText);

    if (parsed.flights.length === 0) {
      flightsSectionMeta.textContent = 'STATUS NOTICE';
      statusFlightsCount.textContent = 'Flights checked';
      flightsContainer.innerHTML = `<div class="editorial-notice-card prose-editorial">${renderMarkdown(parsed.notice)}</div>`;
      return;
    }

    const displayFlights = parsed.flights.slice(0, 6);
    flightsSectionMeta.textContent = `${parsed.flights.length} LIVE ${parsed.flights.length === 1 ? 'OPTION' : 'OPTIONS'}`;
    statusFlightsCount.textContent = `${parsed.flights.length} ${parsed.flights.length === 1 ? 'flight' : 'flights'} checked`;

    const cards = displayFlights.map((f) => {
      const depDelay = f.dep.delay && f.dep.delay !== 'N/A' ? f.dep.delay.replace(' minutes', 'm') : '—';
      const isDelayed = depDelay !== '—' && depDelay !== '0m';
      const terminalText = `${f.dep.terminal || 'N/A'} → ${f.arr.terminal || 'N/A'}`;
      const scheduledTime = formatFlightTime(f.dep.scheduled);
      const arrTime = formatFlightTime(f.arr.scheduled);
      const midLabel = arrTime !== '—' ? arrTime : 'Direct';

      return `
        <article class="flight-card">
          <div class="flight-card-head">
            <div class="flight-carrier">
              <span class="title-md">${escapeHtml(f.airline)}</span>
              <span class="mono-md text-variant">${escapeHtml(f.flight)}</span>
            </div>
            ${renderFlightStatusBadge(f.status)}
          </div>

          <div class="flight-route-row">
            <div class="flight-endpoint">
              <span class="flight-iata">${escapeHtml(f.dep.iata)}</span>
              <span class="flight-airport-name" title="${escapeHtml(f.dep.airport)}">${escapeHtml(f.dep.airport || f.dep.iata)}</span>
            </div>

            <div class="flight-line-wrap">
              <span class="route-dot-origin" aria-hidden="true"></span>
              <div class="route-dotted-line"></div>
              <span class="mono-sm text-muted">${escapeHtml(midLabel)}</span>
              <div class="route-dotted-line"></div>
              <span class="route-dot-dest" aria-hidden="true"></span>
            </div>

            <div class="flight-endpoint is-arrival">
              <span class="flight-iata">${escapeHtml(f.arr.iata)}</span>
              <span class="flight-airport-name" title="${escapeHtml(f.arr.airport)}">${escapeHtml(f.arr.airport || f.arr.iata)}</span>
            </div>
          </div>

          <div class="flight-meta-grid">
            <div>
              <div class="label-caps">TERMINAL</div>
              <div class="mono-md flight-meta-value">${escapeHtml(terminalText)}</div>
            </div>
            <div>
              <div class="label-caps">GATE</div>
              <div class="mono-md flight-meta-value">${escapeHtml(f.dep.gate || 'N/A')}</div>
            </div>
            <div>
              <div class="label-caps">DEPARTURE</div>
              <div class="mono-md flight-meta-value">${escapeHtml(scheduledTime)}</div>
            </div>
            <div>
              <div class="label-caps">DELAY</div>
              <div class="mono-md flight-meta-value ${isDelayed ? 'is-delay' : depDelay === '0m' ? 'is-clear' : ''}">${escapeHtml(depDelay)}</div>
            </div>
          </div>
        </article>
      `;
    });

    flightsContainer.innerHTML = `<div class="flights-grid">${cards.join('')}</div>`;
  }

  function renderHotels(rawHotelText, fallbackHotelSection) {
    const hotels = parseHotels(rawHotelText);

    if (hotels.length === 0) {
      const content = rawHotelText || fallbackHotelSection || 'No hotel results returned.';
      hotelsSectionMeta.textContent = 'STAY SUGGESTIONS';
      statusHotelsCount.textContent = 'Stays checked';
      hotelsContainer.innerHTML = `<div class="editorial-notice-card prose-editorial">${renderMarkdown(content)}</div>`;
      return;
    }

    hotelsSectionMeta.textContent = `${hotels.length} WEB-VERIFIED ${hotels.length === 1 ? 'STAY' : 'STAYS'}`;
    statusHotelsCount.textContent = `${hotels.length} stays found`;

    const rows = hotels.map((h) => {
      const validUrl = safeUrl(h.url);
      const domain = validUrl ? getDomainLabel(validUrl) : '';
      const linkHtml = validUrl
        ? `<a href="${escapeHtml(validUrl)}" target="_blank" rel="noopener noreferrer" class="hotel-link">View stay ↗</a>`
        : '';

      return `
        <div class="hotel-row">
          <div class="hotel-info">
            <div class="hotel-head">
              <h3 class="title-md">${escapeHtml(h.title)}</h3>
              ${domain ? `<span class="mono-sm text-muted">${escapeHtml(domain)}</span>` : ''}
            </div>
            ${h.snippet ? `<p class="body-sm text-variant">${escapeHtml(h.snippet)}</p>` : ''}
          </div>
          ${linkHtml}
        </div>
      `;
    });

    hotelsContainer.innerHTML = `<div class="hotels-card">${rows.join('')}</div>`;
  }

  function extractJsonBlock(text) {
    const str = String(text || '');
    const match = str.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }

  function renderWeather(rawWeatherText, fallbackWeatherSection) {
    const weatherContainer = document.getElementById('weather-container');
    const weatherSectionMeta = document.getElementById('weather-section-meta');
    if (!weatherContainer) return;
    if (weatherSectionMeta) weatherSectionMeta.textContent = 'OPENWEATHER MCP';

    const raw = String(rawWeatherText || '').trim();
    if (!raw && !fallbackWeatherSection) {
      weatherContainer.innerHTML = `<div class="editorial-notice-card">No weather data returned.</div>`;
      return;
    }

    // Parse the two JSON payloads returned by custom_weather_mcp_server.py
    const parts = raw.split(/Forecast:/i);
    const currentRaw = parts[0] || '';
    const forecastRaw = parts[1] || '';

    const currentData = extractJsonBlock(currentRaw);
    const forecastData = extractJsonBlock(forecastRaw);

    if (!currentData && !forecastData) {
      weatherContainer.innerHTML = `<div class="editorial-notice-card prose-editorial">${renderMarkdown(fallbackWeatherSection || raw)}</div>`;
      return;
    }

    let html = '<div class="editorial-notice-card">';

    if (currentData && currentData.temperature_c !== undefined) {
      if (weatherSectionMeta) {
        weatherSectionMeta.textContent = `${(currentData.city || 'DESTINATION').toUpperCase()} · LIVE`;
      }
      html += `
        <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:baseline;justify-content:space-between;margin-bottom:14px;">
          <div>
            <div class="label-caps">CURRENT WEATHER</div>
            <div style="font-size:1.75rem;font-weight:600;line-height:1.2;">${escapeHtml(String(currentData.temperature_c))}°C</div>
            <div class="body-sm text-variant" style="text-transform:capitalize;">${escapeHtml(currentData.condition || '')}</div>
          </div>
          <div style="display:flex;gap:20px;flex-wrap:wrap;">
            <div>
              <div class="label-caps">FEELS LIKE</div>
              <div class="mono-md">${escapeHtml(String(currentData.feels_like_c ?? '—'))}°C</div>
            </div>
            <div>
              <div class="label-caps">HUMIDITY</div>
              <div class="mono-md">${escapeHtml(String(currentData.humidity ?? '—'))}%</div>
            </div>
            <div>
              <div class="label-caps">WIND</div>
              <div class="mono-md">${escapeHtml(String(currentData.wind_speed ?? '—'))} m/s</div>
            </div>
          </div>
        </div>`;
    }

    if (forecastData && Array.isArray(forecastData.forecast) && forecastData.forecast.length > 0) {
      const rows = forecastData.forecast.map((item) => `
        <div class="budget-row">
          <span class="mono-sm text-variant">${escapeHtml(item.datetime || '')}</span>
          <span class="body-sm" style="text-transform:capitalize;">${escapeHtml(item.weather || '')}</span>
          <span class="mono-md">${escapeHtml(String(item.temperature ?? '—'))}°C</span>
        </div>`).join('');
      html += `<div style="margin-top:12px;"><div class="label-caps" style="margin-bottom:6px;">UPCOMING FORECAST</div><div class="budget-card">${rows}</div></div>`;
    }

    html += '</div>';
    weatherContainer.innerHTML = html;
  }

  function renderItinerary(rawItinerary, fallbackSection) {
    const sourceText = rawItinerary || fallbackSection || '';
    const parsedDays = parseItineraryDays(sourceText);
    allDaysExpanded = false;
    toggleAllDaysBtn.textContent = 'Expand all days';

    if (parsedDays.length === 0) {
      toggleAllDaysBtn.hidden = true;
      statusDaysCount.textContent = 'Route mapped';
      itineraryContainer.innerHTML = `<div class="editorial-notice-card prose-editorial">${renderMarkdown(sourceText)}</div>`;
      return;
    }

    toggleAllDaysBtn.hidden = false;
    statusDaysCount.textContent = `${parsedDays.length} ${parsedDays.length === 1 ? 'day' : 'days'} mapped`;

    const items = parsedDays.map((day, idx) => {
      const isOpen = idx < 2;
      const dayBadge = `DAY ${String(day.num).padStart(2, '0')}`;
      let bodyHtml = '';

      if (day.slots.length > 0) {
        bodyHtml = day.slots
          .map(
            (slot) => `
            <div class="day-slot-row">
              <span class="label-caps">${escapeHtml(slot.label)}</span>
              <div class="body-sm">${formatInlineMarkdown(slot.text)}</div>
            </div>`
          )
          .join('');
      } else {
        bodyHtml = `<div class="prose-editorial" style="padding-top:12px;">${renderMarkdown(day.body)}</div>`;
      }

      return `
        <article class="day-accordion">
          <button type="button" class="day-toggle" aria-expanded="${isOpen ? 'true' : 'false'}">
            <div class="day-toggle-left">
              <span class="mono-md day-index">${escapeHtml(dayBadge)}</span>
              <span class="title-md">${escapeHtml(day.title)}</span>
            </div>
            <span class="day-chevron" aria-hidden="true">▾</span>
          </button>
          <div class="day-body" ${isOpen ? '' : 'hidden'}>
            ${bodyHtml}
          </div>
        </article>
      `;
    });

    itineraryContainer.innerHTML = `<div class="itinerary-list">${items.join('')}</div>`;

    itineraryContainer.querySelectorAll('.day-toggle').forEach((toggle) => {
      toggle.addEventListener('click', () => {
        const expanded = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        toggle.nextElementSibling.hidden = expanded;
      });
    });
  }

  function renderBudget(budgetSectionText, fallbackBudgetResults) {
    const primaryText = String(budgetSectionText || '').trim();
    const fallbackText = String(fallbackBudgetResults || '').trim();
    const sourceText = primaryText || fallbackText;
    if (!sourceText) {
      budgetContainer.innerHTML = `<div class="editorial-notice-card">See the Complete Travel Brief tab for estimated cost notes.</div>`;
      return;
    }

    let rows = parseBudgetTable(primaryText);
    if (rows.length === 0 && fallbackText) {
      rows = parseBudgetTable(fallbackText);
    }
    if (rows.length === 0) {
      budgetContainer.innerHTML = `<div class="editorial-notice-card prose-editorial">${renderMarkdown(sourceText)}</div>`;
      return;
    }

    budgetContainer.innerHTML = `
      <div class="budget-card">
        ${rows
          .map(
            (r) => `
            <div class="budget-row ${r.isTotal ? 'is-total' : ''}">
              <span class="body-md budget-label">${escapeHtml(r.label)}</span>
              <span class="mono-md budget-amount">${escapeHtml(r.amount)}</span>
            </div>`
          )
          .join('')}
      </div>
    `;
  }

  function formatAgentChips(agents) {
    if (!Array.isArray(agents) || agents.length === 0) return '';
    return agents
      .map((name) => `<span class="agent-chip">${escapeHtml(String(name).replace(/_/g, ' '))}</span>`)
      .join('');
  }

  function renderSupervisorMeta(trip) {
    const agents = Array.isArray(trip.selected_agents) ? trip.selected_agents : [];
    const reasoning = String(trip.supervisor_reasoning || '').trim();

    if (agents.length === 0 && !reasoning) {
      supervisorMetaStrip.hidden = true;
      supervisorMetaStrip.innerHTML = '';
      return;
    }

    supervisorMetaStrip.innerHTML = `
      ${agents.length ? `<div class="agent-chip-row">${formatAgentChips(agents)}</div>` : ''}
      ${reasoning ? `<p class="body-sm text-variant">${escapeHtml(reasoning)}</p>` : ''}
    `;
    supervisorMetaStrip.hidden = false;
  }

  function renderHitlGate(trip) {
    const awaiting = Boolean(trip.requires_approval);
    hitlReviewSection.hidden = !awaiting;
    refineBarWrap.hidden = awaiting;
    if (statusBriefLabel) {
      statusBriefLabel.textContent = awaiting ? 'Awaiting approval' : 'Brief ready';
    }

    if (!awaiting) return;

    hitlApprovalMsg.textContent =
      trip.approval_request ||
      'Please review the generated draft itinerary. Approve it to create the final polished plan, or provide feedback for revision.';

    const agents = Array.isArray(trip.selected_agents) ? trip.selected_agents : [];
    const reasoning = String(trip.supervisor_reasoning || '').trim();
    if (agents.length > 0 || reasoning) {
      hitlAgentsList.innerHTML = formatAgentChips(agents);
      hitlReasoningText.textContent = reasoning;
      hitlSupervisorBox.hidden = false;
    } else {
      hitlSupervisorBox.hidden = true;
    }

    hitlFeedbackInput.value = '';
  }

  function activateTab(targetTab) {
    tabBtns.forEach((btn) => {
      const active = btn.dataset.tab === targetTab;
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.classList.toggle('is-active', active);
    });

    tripSections.forEach((sec) => {
      const secName = sec.dataset.section;
      if (targetTab === 'overview') {
        sec.hidden = secName === 'brief';
      } else {
        sec.hidden = secName !== targetTab;
      }
    });
  }

  function renderTripResults(trip, statusNote) {
    currentTrip = trip;
    activeThreadId = trip.thread_id || null;

    const sections = parseAnswerSections(trip.answer);
    const awaitingApproval = Boolean(trip.requires_approval);

    // Header pill + Summary
    activeTripPillText.textContent = `${trip.originIata} → ${trip.destIata} · ${trip.days} ${trip.days === 1 ? 'day' : 'days'}`;
    summaryKicker.textContent = awaitingApproval
      ? `DRAFT BRIEF · AWAITING HUMAN APPROVAL`
      : `TRIP BRIEF · ${trip.budget.toUpperCase()} PACE`;
    summaryHeadline.textContent = trip.origin
      ? `${trip.origin} to ${trip.dest}: ${trip.days}-day travel brief`
      : `${trip.dest}: ${trip.days}-day travel brief`;

    summaryBody.innerHTML = renderMarkdown(
      awaitingApproval
        ? 'Draft itinerary and specialist research are ready below. Approve this draft or request a revision above to generate the final polished brief.'
        : (sections.summary || trip.answer)
    );
    summaryMetaRoute.textContent = `${trip.originIata} → ${trip.destIata}`;
    const nights = Math.max(0, trip.days - 1);
    summaryMetaDuration.textContent = `${trip.days} ${trip.days === 1 ? 'day' : 'days'}${nights ? ` · ${nights} ${nights === 1 ? 'night' : 'nights'}` : ''}`;
    summaryMetaBudget.textContent = trip.budget;
    summaryMetaCalls.textContent = `${trip.llm_calls || 4} calls`;

    refinementStatus.textContent = statusNote || (awaitingApproval ? 'Waiting for approval' : 'Updated just now');
    refinementStatus.classList.toggle('text-primary', Boolean(statusNote) || awaitingApproval);
    refinementStatus.classList.toggle('text-variant', !statusNote && !awaitingApproval);

    renderSupervisorMeta(trip);
    renderHitlGate(trip);

    renderFlights(trip.flight_results);
    renderHotels(trip.hotel_results, sections.hotels);
    renderWeather(trip.weather_results, sections.weather);
    renderItinerary(trip.itinerary || sections.itinerary, sections.itinerary);
    renderBudget(sections.budget, trip.budget_results);

    if (sections.recommendations) {
      recommendationsContainer.innerHTML = renderMarkdown(sections.recommendations);
    } else if (awaitingApproval) {
      recommendationsContainer.innerHTML = '<p class="text-muted">Final recommendations will be generated once you approve or submit revision feedback for the draft.</p>';
    } else {
      recommendationsContainer.innerHTML = '<p class="text-muted">Check the Full Brief tab for additional practical recommendations.</p>';
    }

    briefThreadId.textContent = trip.thread_id ? `SESSION ${trip.thread_id.slice(0, 14)}` : '';
    fullBriefContainer.innerHTML = renderMarkdown(trip.answer);

    updateSaveButtonState();
    activateTab('overview');
    showView('results');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // =========================
  // API Calls (POST /api/travel & /api/travel/resume)
  // =========================

  function buildTripRecord(data, message, fallbackThreadId, meta) {
    return {
      id: data.thread_id || fallbackThreadId || `trip_${Date.now()}`,
      thread_id: data.thread_id || fallbackThreadId || null,
      origin: meta.origin,
      originIata: meta.originIata,
      dest: meta.dest,
      destIata: meta.destIata,
      days: meta.days,
      budget: meta.budget,
      prompt: message,
      answer: data.answer || '',
      requires_approval: Boolean(data.requires_approval),
      approval_request: data.approval_request || '',
      guardrail_allowed: data.guardrail_allowed !== false,
      guardrail_reason: data.guardrail_reason || '',
      selected_agents: Array.isArray(data.selected_agents) ? data.selected_agents : [],
      trip_constraints: data.trip_constraints || {},
      supervisor_reasoning: data.supervisor_reasoning || '',
      flight_results: data.flight_results || '',
      hotel_results: data.hotel_results || '',
      weather_results: data.weather_results || '',
      budget_results: data.budget_results || '',
      itinerary: data.itinerary || '',
      approved: data.approved,
      human_feedback: data.human_feedback || '',
      llm_calls: data.llm_calls || 0,
      savedAt: Date.now()
    };
  }

  async function callTravelApi(message, threadId, meta, isRefinement = false) {
    hideError();
    lastSubmitPayload = { message, threadId, meta, isRefinement };

    if (activeAbortController) activeAbortController.abort();
    activeAbortController = new AbortController();

    if (isRefinement) {
      refineSubmitBtn.disabled = true;
      refineSubmitBtn.querySelector('span').textContent = 'Updating...';
      refinementStatus.textContent = 'Updating brief...';
      refinementStatus.classList.add('text-primary');
    } else {
      buildBtn.disabled = true;
      const title = meta.origin ? `${meta.origin} to ${meta.dest}` : meta.dest;
      showView('loading');
      startLoadingPipeline(title);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    try {
      const response = await fetch('/api/travel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          thread_id: threadId || null
        }),
        signal: activeAbortController.signal
      });

      let data = {};
      try {
        data = await response.json();
      } catch {
        throw new Error(`Server returned HTTP ${response.status} with an unexpected response.`);
      }

      if (!response.ok || !data.success) {
        throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
      }

      stopLoadingPipeline();

      if (data.guardrail_allowed === false) {
        if (!isRefinement) {
          showView('home');
        } else {
          refinementStatus.textContent = 'Blocked by guardrail';
          refinementStatus.classList.remove('text-primary');
        }
        showError(
          data.guardrail_reason || data.answer || 'TripMate AI can only help with travel-planning requests.',
          'Blocked by travel-scope guardrail'
        );
        return;
      }

      const tripRecord = buildTripRecord(data, message, threadId, meta);
      const statusText = tripRecord.requires_approval
        ? 'Draft ready · awaiting approval'
        : (isRefinement ? `Refined: "${message.slice(0, 36)}${message.length > 36 ? '…' : ''}"` : '');

      renderTripResults(tripRecord, statusText);
      if (isRefinement) {
        refineInput.value = '';
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      stopLoadingPipeline();
      if (!isRefinement) {
        showView('home');
      } else {
        refinementStatus.textContent = 'Update failed';
        refinementStatus.classList.remove('text-primary');
      }
      showError(err.message);
    } finally {
      buildBtn.disabled = false;
      refineSubmitBtn.disabled = false;
      refineSubmitBtn.querySelector('span').textContent = 'Update →';
      activeAbortController = null;
    }
  }

  async function callResumeApi(approved, feedback = '') {
    if (!activeThreadId || !currentTrip) {
      showError('Missing active travel thread to resume.');
      return;
    }

    hideError();
    hitlApproveBtn.disabled = true;
    hitlReviseBtn.disabled = true;
    hitlApproveBtn.querySelector('span').textContent = approved ? 'Finalizing...' : 'Approve & Finalize →';
    hitlReviseBtn.querySelector('span').textContent = approved ? 'Revise with Feedback' : 'Revising...';
    refinementStatus.textContent = approved ? 'Finalizing brief...' : 'Applying revision feedback...';
    refinementStatus.classList.add('text-primary');

    if (activeAbortController) activeAbortController.abort();
    activeAbortController = new AbortController();

    try {
      const response = await fetch('/api/travel/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          thread_id: activeThreadId,
          approved,
          feedback
        }),
        signal: activeAbortController.signal
      });

      let data = {};
      try {
        data = await response.json();
      } catch {
        throw new Error(`Server returned HTTP ${response.status} with an unexpected response.`);
      }

      if (!response.ok || !data.success) {
        throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
      }

      const tripRecord = buildTripRecord(data, currentTrip.prompt, activeThreadId, currentTrip);
      const statusText = approved ? 'Approved & finalized' : 'Revised with your feedback';
      renderTripResults(tripRecord, statusText);
    } catch (err) {
      if (err.name === 'AbortError') return;
      refinementStatus.textContent = 'Approval failed';
      refinementStatus.classList.remove('text-primary');
      showError(err.message);
    } finally {
      hitlApproveBtn.disabled = false;
      hitlReviseBtn.disabled = false;
      hitlApproveBtn.querySelector('span').textContent = 'Approve & Finalize →';
      hitlReviseBtn.querySelector('span').textContent = 'Revise with Feedback';
      activeAbortController = null;
    }
  }

  // =========================
  // Saved Trips (localStorage)
  // =========================

  function loadSavedTrips() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function persistSavedTrips(trips) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trips.slice(0, MAX_SAVED_TRIPS)));
    } catch {
      // Ignore storage quota errors silently
    }
    updateSavedCountBadge();
  }

  function updateSavedCountBadge() {
    const count = loadSavedTrips().length;
    savedCountBadge.textContent = String(count);
    savedCountBadge.hidden = count === 0;
  }

  function isCurrentTripSaved() {
    if (!currentTrip) return false;
    return loadSavedTrips().some((t) => t.id === currentTrip.id);
  }

  function updateSaveButtonState() {
    const saved = isCurrentTripSaved();
    saveCurrentTripBtn.textContent = saved ? 'Saved ✓' : 'Save trip';
    saveCurrentTripBtn.classList.toggle('is-saved', saved);
  }

  function toggleSaveCurrentTrip() {
    if (!currentTrip) return;
    let trips = loadSavedTrips();
    const exists = trips.some((t) => t.id === currentTrip.id);
    if (exists) {
      trips = trips.filter((t) => t.id !== currentTrip.id);
    } else {
      trips.unshift({ ...currentTrip, savedAt: Date.now() });
    }
    persistSavedTrips(trips);
    updateSaveButtonState();
    renderSavedDrawerList();
  }

  function renderSavedDrawerList() {
    const trips = loadSavedTrips();
    if (trips.length === 0) {
      savedDrawerList.innerHTML = `<div class="saved-empty">No saved trips yet. Build an itinerary and click <strong>Save trip</strong> to keep it here for quick reference.</div>`;
      return;
    }

    savedDrawerList.innerHTML = trips
      .map(
        (t) => `
        <div class="saved-trip-item" data-trip-id="${escapeHtml(t.id)}">
          <div class="saved-trip-top">
            <span class="saved-trip-route">${escapeHtml(t.origin ? `${t.origin} → ${t.dest}` : t.dest)}</span>
            <span class="mono-sm text-muted">${escapeHtml(`${t.originIata || ''} → ${t.destIata || ''}`)}</span>
          </div>
          <div class="body-sm text-variant">${escapeHtml(`${t.days} ${t.days === 1 ? 'day' : 'days'} · ${t.budget} · ${formatTimestamp(t.savedAt)}`)}</div>
          <div class="saved-trip-actions">
            <button type="button" class="hotel-link saved-open-btn" data-open-id="${escapeHtml(t.id)}">Open brief →</button>
            <button type="button" class="saved-delete-btn" data-delete-id="${escapeHtml(t.id)}">Remove</button>
          </div>
        </div>`
      )
      .join('');

    savedDrawerList.querySelectorAll('.saved-open-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const trip = loadSavedTrips().find((t) => t.id === btn.dataset.openId);
        if (trip) {
          closeSavedDrawer();
          hideError();
          renderTripResults(trip, `Loaded saved brief · ${formatTimestamp(trip.savedAt)}`);
        }
      });
    });

    savedDrawerList.querySelectorAll('.saved-delete-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const filtered = loadSavedTrips().filter((t) => t.id !== btn.dataset.deleteId);
        persistSavedTrips(filtered);
        updateSaveButtonState();
        renderSavedDrawerList();
      });
    });
  }

  function openSavedDrawer() {
    renderSavedDrawerList();
    savedDrawerBackdrop.hidden = false;
  }

  function closeSavedDrawer() {
    savedDrawerBackdrop.hidden = true;
  }

  function resetToHome() {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    stopLoadingPipeline();
    hideError();
    currentTrip = null;
    activeThreadId = null;
    showView('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // =========================
  // Event Listeners
  // =========================

  originInput.addEventListener('input', () => {
    originIata.textContent = inferIata(originInput.value, 'DEL');
  });

  destInput.addEventListener('input', () => {
    destIata.textContent = inferIata(destInput.value, 'KIX');
    syncQuickPillToInput();
  });

  swapBtn.addEventListener('click', () => {
    swapBtn.classList.add('is-swapping');
    setTimeout(() => swapBtn.classList.remove('is-swapping'), 180);

    const prevOrigin = originInput.value;
    const prevOriginCode = originIata.textContent;
    originInput.value = destInput.value;
    originIata.textContent = destIata.textContent;
    destInput.value = prevOrigin;
    destIata.textContent = prevOriginCode;
    syncQuickPillToInput();
  });

  daysMinus.addEventListener('click', () => {
    if (days > 1) {
      days -= 1;
      daysLabel.textContent = `${days} ${days === 1 ? 'day' : 'days'}`;
    }
  });

  daysPlus.addEventListener('click', () => {
    if (days < 21) {
      days += 1;
      daysLabel.textContent = `${days} days`;
    }
  });

  budgetPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      activeBudget = pill.dataset.budget;
      budgetPills.forEach((p) => {
        const active = p === pill;
        p.setAttribute('aria-pressed', active ? 'true' : 'false');
        p.classList.toggle('is-active', active);
      });
    });
  });

  quickPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const idx = CITIES.findIndex((c) => c.name === pill.dataset.city);
      if (idx !== -1) setHeroCity(idx, true);
    });
  });

  destCards.forEach((card) => {
    card.addEventListener('click', () => {
      const idx = CITIES.findIndex((c) => c.name === card.dataset.selectCity);
      if (idx !== -1) {
        setHeroCity(idx, true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });

  photoPrev.addEventListener('click', () => setHeroCity(currentCityIndex - 1, true));
  photoNext.addEventListener('click', () => setHeroCity(currentCityIndex + 1, true));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const message = buildPromptFromComposer();
    if (!message) {
      showError('Please enter a destination city or describe your trip in the notes box.');
      destInput.focus();
      return;
    }

    const meta = {
      origin: originInput.value.trim(),
      originIata: originInput.value.trim() ? inferIata(originInput.value, 'DEL') : 'ANY',
      dest: destInput.value.trim() || 'Custom Trip',
      destIata: destInput.value.trim() ? inferIata(destInput.value, 'DST') : 'TRP',
      days,
      budget: activeBudget
    };

    callTravelApi(message, null, meta, false);
  });

  refineForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = refineInput.value.trim();
    if (!val || !currentTrip) return;

    const contextualMessage = `${val} (Original trip context: ${currentTrip.origin ? `${currentTrip.origin} to ` : ''}${currentTrip.dest}, ${currentTrip.days} days, ${currentTrip.budget} pace.)`;
    callTravelApi(contextualMessage, activeThreadId, { ...currentTrip }, true);
  });

  hitlApproveBtn.addEventListener('click', () => {
    callResumeApi(true, hitlFeedbackInput.value.trim());
  });

  hitlReviseBtn.addEventListener('click', () => {
    const feedback = hitlFeedbackInput.value.trim();
    if (!feedback) {
      showError('Please enter revision feedback before requesting changes.', 'Revision feedback needed');
      hitlFeedbackInput.focus();
      return;
    }
    callResumeApi(false, feedback);
  });

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  });

  toggleAllDaysBtn.addEventListener('click', () => {
    allDaysExpanded = !allDaysExpanded;
    itineraryContainer.querySelectorAll('.day-toggle').forEach((toggle) => {
      toggle.setAttribute('aria-expanded', allDaysExpanded ? 'true' : 'false');
      toggle.nextElementSibling.hidden = !allDaysExpanded;
    });
    toggleAllDaysBtn.textContent = allDaysExpanded ? 'Collapse all days' : 'Expand all days';
  });

  saveCurrentTripBtn.addEventListener('click', toggleSaveCurrentTrip);

  copyBriefBtn.addEventListener('click', async () => {
    if (!currentTrip || !currentTrip.answer) return;
    try {
      await navigator.clipboard.writeText(currentTrip.answer);
      const prev = copyBriefBtn.textContent;
      copyBriefBtn.textContent = 'Copied ✓';
      setTimeout(() => { copyBriefBtn.textContent = prev; }, 1600);
    } catch {
      showError('Could not copy to clipboard. You can select the text inside the Full Brief tab.');
    }
  });

  printBriefBtn.addEventListener('click', () => window.print());

  cancelLoadingBtn.addEventListener('click', resetToHome);
  newTripBtn.addEventListener('click', resetToHome);
  brandHomeLink.addEventListener('click', (e) => {
    e.preventDefault();
    resetToHome();
  });

  savedTripsBtn.addEventListener('click', openSavedDrawer);
  closeSavedDrawerBtn.addEventListener('click', closeSavedDrawer);
  savedDrawerBackdrop.addEventListener('click', (e) => {
    if (e.target === savedDrawerBackdrop) closeSavedDrawer();
  });

  errorDismissBtn.addEventListener('click', hideError);
  errorRetryBtn.addEventListener('click', () => {
    if (lastSubmitPayload) {
      callTravelApi(
        lastSubmitPayload.message,
        lastSubmitPayload.threadId,
        lastSubmitPayload.meta,
        lastSubmitPayload.isRefinement
      );
    } else {
      hideError();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !savedDrawerBackdrop.hidden) {
      closeSavedDrawer();
    }
  });

  // Init
  updateSavedCountBadge();
})();
