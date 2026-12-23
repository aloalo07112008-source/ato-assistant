/* ATO Tax Assistant v2 — Browser-Local Engine (Zero Dependencies)
 * Runs 100% locally in the user's browser on static hosts (e.g. Vercel Hobby)
 * using IndexedDB + Web Crypto API (PBKDF2-SHA256 200k + AES-256-GCM + RFC 6238 TOTP).
 * Personal data never leaves the user's device.
 */
(function (global) {
  "use strict";

  const DB_NAME = "AtoTaxAssistantBrowserDB";
  const DB_VERSION = 1;

  const FULL_ATO_SOURCES = [
    { topic: "Work-related car expenses (D1 — Cents per km & Logbook)", url: "https://www.ato.gov.au/individuals-and-families/income-deductions-offsets-and-records/deductions-you-can-claim/cars-transport-and-travel/motor-vehicle-and-car-expenses" },
    { topic: "Work-related travel expenses (D2)", url: "https://www.ato.gov.au/individuals-and-families/income-deductions-offsets-and-records/deductions-you-can-claim/cars-transport-and-travel/overnight-travel-expenses-and-allowances" },
    { topic: "Working from home expenses (D5 — Fixed rate method)", url: "https://www.ato.gov.au/individuals-and-families/income-deductions-offsets-and-records/deductions-you-can-claim/working-from-home-expenses" },
    { topic: "Tools, equipment and assets ($300 instant deduction & depreciation)", url: "https://www.ato.gov.au/individuals-and-families/income-deductions-offsets-and-records/deductions-you-can-claim/tools-equipment-and-other-assets" },
    { topic: "Managed funds, ETFs & Trust distributions (Item 13 / AMMA)", url: "https://www.ato.gov.au/individuals-and-families/investments-and-assets/managed-investment-trusts" },
    { topic: "Capital Gains Tax (Item 18 — Shares, ETFs, Crypto, Property)", url: "https://www.ato.gov.au/individuals-and-families/investments-and-assets/capital-gains-tax" },
    { topic: "Rental properties (Item 21)", url: "https://www.ato.gov.au/individuals-and-families/investments-and-assets/residential-rental-properties" },
    { topic: "Foreign income & Foreign Income Tax Offset (Item 20)", url: "https://www.ato.gov.au/individuals-and-families/income-deductions-offsets-and-records/income-you-must-declare/foreign-and-worldwide-income" },
    { topic: "Gifts & donations (D9), Managing tax affairs (D10) & Personal Super (D12)", url: "https://www.ato.gov.au/individuals-and-families/your-tax-return/instructions-to-complete-your-tax-return" }
  ];

  const FULL_MYTAX_MAPPING = {
    INCOME: {
      section: "Income statements and payment summaries",
      question: "You had salary, wages, allowances, tips, bonuses etc.",
      checkbox_when_has_data: "Yes",
      fields: ["Gross payments", "Total tax withheld"],
      keep_records: "Keep payslips and reconcile against your Tax Ready Income Statement in myGov for 5 years."
    },
    BANK_DIVIDENDS: {
      section: "Interest (Item 10) & Dividends (Item 11)",
      question: "Did you earn Australian bank interest or share dividends?",
      checkbox_when_has_data: "Yes",
      fields: ["Gross interest (10L)", "Unfranked (11S)", "Franked (11T)", "Franking credits (11U)", "TFN withheld"],
      keep_records: "Keep annual bank interest summaries and share registry dividend statements for 5 years."
    },
    ESS: {
      section: "Employee Share Schemes — ESS (Item 12)",
      question: "Did you receive discount income under an Employee Share Scheme?",
      checkbox_when_has_data: "Yes",
      fields: ["Discount from taxed-upfront or tax-deferred schemes (12D–12G)", "TFN amounts withheld (12C)"],
      keep_records: "Keep employer ESS statements and vesting/grant notices for 5 years after disposal."
    },
    SOLE_TRADER: {
      section: "Business / Sole Trader (ABN) & Gig Economy (Items 14–16)",
      question: "Did you earn income as a sole trader, freelancer, or gig economy driver/contractor?",
      checkbox_when_has_data: "Yes",
      fields: ["Gross business income", "Business expenses", "Net business income or loss", "PSI / Non-commercial loss tests"],
      keep_records: "Keep all ABN invoices, platform summaries, BAS lodgements, and business expense receipts for 5 years."
    },
    TRUST_FUND: {
      section: "Managed funds & Trust distributions (Item 13)",
      question: "Did you receive distributions from a managed fund, ETF, or family/unit trust?",
      checkbox_when_has_data: "Yes",
      fields: ["Non-primary production income (13U)", "Franked distributions (13C)", "Franking credits (13Q)", "Capital gains & Foreign income components", "TFN withholding (13R)"],
      keep_records: "Keep AMMA / Standard Distribution Statements and AMIT cost base adjustment records for 5 years (and until disposal + 5 years)."
    },
    CGT: {
      section: "Capital gains or losses (Item 18)",
      question: "Did you have a capital gains tax event (sold shares, ETFs, crypto, or property)?",
      checkbox_when_has_data: "Yes",
      fields: ["Total current year capital gains (18H)", "Net capital gain (18A)", "Net capital losses carried forward (18V)"],
      keep_records: "Keep buy/sell contract notes, brokerage/stamp duty invoices, and crypto transaction logs for 5 years AFTER the CGT event."
    },
    RENTAL: {
      section: "Rent — Rental property income & deductions (Item 21)",
      question: "Did you earn rent from a rental property or room rental?",
      checkbox_when_has_data: "Yes",
      fields: ["Gross rent", "Interest on loan", "Agent fees, rates, insurance, repairs, Div 40 & Div 43 depreciation", "Net rent"],
      keep_records: "Keep annual agent statements, loan statements, repair invoices, and depreciation schedules for 5 years."
    },
    FOREIGN_INCOME: {
      section: "Foreign income, assets and entities (Item 20)",
      question: "Did you receive foreign employment, dividends, interest, pension, or rental income?",
      checkbox_when_has_data: "Yes",
      fields: ["Assessable foreign source income (20E/20M)", "Foreign income tax offset — FITO (20O)", "Foreign assets > $50,000 question (20P)"],
      keep_records: "Keep overseas tax statements, dividend vouchers, and ATO exchange rate conversion records for 5 years."
    },
    D1: {
      section: "Deductions > Work-related car expenses (D1)",
      question: "Did you have work-related car expenses?",
      checkbox_when_has_data: "Yes",
      fields: ["Method: Cents per kilometre OR Logbook", "Business kilometres / Logbook %", "Total claim amount"],
      keep_records: "Keep written evidence/diary of business kilometres or a valid 12-week logbook + running cost receipts for 5 years."
    },
    D2: {
      section: "Deductions > Work-related travel expenses (D2)",
      question: "Did you have work-related travel expenses (overnight travel, flights, tolls, parking, public transport)?",
      checkbox_when_has_data: "Yes",
      fields: ["Travel description", "Amount"],
      keep_records: "Keep flight/hotel/meal receipts and a travel diary (required for 6+ consecutive nights away from home) for 5 years."
    },
    D3: {
      section: "Deductions > Work-related clothing, laundry and dry-cleaning expenses (D3)",
      question: "Did you have work-related clothing, laundry or dry-cleaning expenses?",
      checkbox_when_has_data: "Yes",
      fields: ["Clothing type (Protective / Occupation-specific / Compulsory uniform)", "Amount"],
      keep_records: "Keep receipts for compulsory uniforms/protective clothing and laundry basis for 5 years."
    },
    D4: {
      section: "Deductions > Work-related self-education expenses (D4)",
      question: "Did you have work-related self-education expenses?",
      checkbox_when_has_data: "Yes",
      fields: ["Self-education category", "Expense description", "Amount"],
      keep_records: "Keep course invoices and evidence of relevance to your current work for 5 years."
    },
    D5: {
      section: "Deductions > Other work-related expenses (D5)",
      question: "Did you have other work-related expenses (WFH, tools/equipment, phone & internet, union fees)?",
      checkbox_when_has_data: "Yes",
      fields: ["Description (WFH fixed rate / Equipment / Phone & Internet work %)", "Amount"],
      keep_records: "Keep full-year WFH hours log + supporting utility bill, receipts, and 4-week usage diaries for 5 years."
    },
    D6: {
      section: "Deductions > Low-value pool deduction (D6)",
      question: "Are you claiming a low-value pool deduction?",
      checkbox_when_has_data: "Yes",
      fields: ["Low-value pool deduction amount"],
      keep_records: "Keep asset purchase receipts and annual low-value pool balance schedules for 5 years."
    },
    D7: {
      section: "Deductions > Interest deductions (D7)",
      question: "Did you incur expenses earning Australian interest income (e.g. investment account fees)?",
      checkbox_when_has_data: "Yes",
      fields: ["Interest deduction amount"],
      keep_records: "Keep bank fee statements and investment loan interest statements for 5 years."
    },
    D8: {
      section: "Deductions > Dividend deductions (D8)",
      question: "Did you incur expenses earning dividend income (e.g. margin loan interest, investment advice)?",
      checkbox_when_has_data: "Yes",
      fields: ["Dividend deduction amount"],
      keep_records: "Keep margin loan interest statements and investment management fee invoices for 5 years."
    },
    D9: {
      section: "Deductions > Gifts or donations (D9)",
      question: "Did you make gifts or donations of $2 or more to a DGR?",
      checkbox_when_has_data: "Yes",
      fields: ["Organisation name (DGR)", "Amount"],
      keep_records: "Keep DGR donation receipts of $2 or more for 5 years."
    },
    D10: {
      section: "Deductions > Cost of managing tax affairs (D10)",
      question: "Did you pay a Registered Tax Agent, ATO interest, or tax preparation costs?",
      checkbox_when_has_data: "Yes",
      fields: ["Interest charged by the ATO", "Litigation costs", "Other expenses incurred in managing your tax affairs"],
      keep_records: "Keep tax agent invoices and receipts for 5 years."
    },
    D12: {
      section: "Deductions > Personal super contributions (D12)",
      question: "Did you make personal after-tax super contributions you intend to claim as a deduction?",
      checkbox_when_has_data: "Yes",
      fields: ["Super fund name & ABN", "Account number", "Personal super contribution deduction amount"],
      keep_records: "MANDATORY: Keep your signed 'Notice of Intent to Claim' AND written acknowledgment from your super fund BEFORE lodging myTax."
    },
    D15: {
      section: "Deductions > Other deductions (D15)",
      question: "Did you have other allowable deductions (e.g. income protection insurance outside super)?",
      checkbox_when_has_data: "Yes",
      fields: ["Description", "Amount"],
      keep_records: "Keep income protection policy tax statements (exclude life/TPD/trauma components) and receipts for 5 years."
    }
  };

  // Embedded fallback rules & templates so the app works even if only web/ is deployed
  const DEFAULT_RULES = {
    "FY2025-26": {
      financial_year: "FY2025-26",
      start_date: "2025-07-01",
      end_date: "2026-06-30",
      status: "unverified",
      verified_by: null,
      verified_at: null,
      last_checked: "2026-07-01",
      notes: "New financial year: UNVERIFIED. Check current cents/km, WFH fixed rate, instant asset threshold, CGT/Trust/Rental instructions, and myTax labels on ato.gov.au, then click Confirm Rules before calculations run.",
      sources: FULL_ATO_SOURCES,
      rates: {
        cents_per_km_rate: 0.88,
        cents_per_km_max_km: 5000,
        wfh_fixed_rate_per_hour: 0.70,
        instant_asset_deduction_threshold_aud: 300.0,
        gst_divisor: 11.0,
        gst_tolerance_aud: 0.05,
        cgt_discount_rate: 0.50,
        fito_no_calc_limit_aud: 1000.0,
        medicare_levy_rate: 0.02,
        mls_single_threshold_aud: 101000,
        mls_tier2_threshold_aud: 118000,
        mls_tier3_threshold_aud: 158000,
        help_min_threshold_aud: 67000,
        gst_registration_threshold_aud: 75000,
        record_keeping_years: 5
      },
      mytax_mapping: FULL_MYTAX_MAPPING
    },
    "FY2024-25": {
      financial_year: "FY2024-25",
      start_date: "2024-07-01",
      end_date: "2025-06-30",
      status: "unverified",
      verified_by: null,
      verified_at: null,
      last_checked: "2025-07-01",
      notes: "Please verify the latest rates on ato.gov.au before clicking Confirm Rules. While unverified, the app will NOT calculate deductions and will flag records instead.",
      sources: FULL_ATO_SOURCES,
      rates: {
        cents_per_km_rate: 0.88,
        cents_per_km_max_km: 5000,
        wfh_fixed_rate_per_hour: 0.70,
        instant_asset_deduction_threshold_aud: 300.0,
        gst_divisor: 11.0,
        gst_tolerance_aud: 0.05,
        cgt_discount_rate: 0.50,
        fito_no_calc_limit_aud: 1000.0,
        medicare_levy_rate: 0.02,
        mls_single_threshold_aud: 97000,
        mls_tier2_threshold_aud: 113000,
        mls_tier3_threshold_aud: 151000,
        help_min_threshold_aud: 54435,
        gst_registration_threshold_aud: 75000,
        record_keeping_years: 5
      },
      mytax_mapping: FULL_MYTAX_MAPPING
    }
  };

  const DEFAULT_TEMPLATES = {
    receipt_expense: {
      doc_type: "receipt_expense",
      ato_category: "D5",
      allowed_categories: ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D12", "D15"],
      required_fields: ["date", "supplier_name", "total_amount", "currency"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Invoice / Receipt Date" },
        supplier_name: { type: "string", label: "Supplier / Organisation" },
        abn: { type: "string", label: "ABN (11 digits)" },
        description: { type: "string", label: "Expense Description" },
        total_amount: { type: "number", label: "Total Amount" },
        gst_amount: { type: "number", label: "GST Included (if any)" },
        gst_treatment: { type: "select", options: ["standard_gst", "mixed_gst", "gst_free"], default: "standard_gst", label: "GST Treatment (prevents false alarms)" },
        currency: { type: "string", default: "AUD", label: "Currency (AUD/USD/...)" },
        exchange_rate: { type: "number", default: 1.0, label: "Exchange Rate to AUD" },
        work_use_percent: { type: "number", default: 100, label: "Work-Related Use (%)" },
        is_asset: { type: "boolean", default: false, label: "Depreciating Asset / Equipment?" },
        part_of_set_over_300: { type: "boolean", default: false, label: "Part of a Set > $300 AUD?" },
        substantially_identical_over_300: { type: "boolean", default: false, label: "Identical Items Totalling > $300?" },
        depreciation_method: { type: "select", options: ["diminishing_value", "prime_cost"], default: "diminishing_value", label: "ATO Depreciation Method" },
        asset_effective_life_years: { type: "number", label: "Effective Life (Yrs: Laptop=2, Monitor=4, Chair=10)" },
        is_dgr: { type: "boolean", default: false, label: "Registered DGR Charity (for D9)" }
      }
    },
    car_d1: {
      doc_type: "car_d1",
      ato_category: "D1",
      required_fields: ["date", "description", "kilometres"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Log / Period Date" },
        method: { type: "select", options: ["cents_per_km", "logbook"], default: "cents_per_km", label: "D1 Claim Method" },
        description: { type: "string", label: "Trip Purpose / Car Description" },
        kilometres: { type: "number", label: "Work Kilometres (Cents/km, max 5,000 km)" },
        logbook_business_use_percent: { type: "number", label: "Logbook Business Use % (12-week logbook)" },
        logbook_total_running_costs: { type: "number", label: "Total Annual Car Running Costs (AUD, Logbook)" },
        vehicle_rego: { type: "string", label: "Vehicle Registration (optional)" }
      }
    },
    wfh_d5: {
      doc_type: "wfh_d5",
      ato_category: "D5",
      required_fields: ["date", "period_label", "wfh_hours"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Log End Date" },
        period_label: { type: "string", label: "Period (e.g., Q1 FY2025-26)" },
        wfh_hours: { type: "number", label: "Actual WFH Hours" },
        has_supporting_bill: { type: "boolean", default: true, label: "At least 1 utility/internet bill kept?" }
      }
    },
    payslip: {
      doc_type: "payslip",
      ato_category: "INCOME",
      required_fields: ["date", "employer_name", "gross_pay", "tax_withheld", "net_pay"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Pay Date" },
        pay_period_start: { type: "date", format: "YYYY-MM-DD", label: "Pay Period Start" },
        pay_period_end: { type: "date", format: "YYYY-MM-DD", label: "Pay Period End" },
        employer_name: { type: "string", label: "Employer Name" },
        abn: { type: "string", label: "Employer ABN (11 digits)" },
        gross_pay: { type: "number", label: "Gross Pay (AUD)" },
        tax_withheld: { type: "number", label: "PAYG Tax Withheld (AUD)" },
        net_pay: { type: "number", label: "Net Pay (AUD)" },
        superannuation: { type: "number", label: "Superannuation (AUD)" },
        ytd_gross: { type: "number", label: "YTD Gross (AUD)" },
        ytd_tax: { type: "number", label: "YTD Tax Withheld (AUD)" }
      }
    },
    trust_distribution: {
      doc_type: "trust_distribution",
      ato_category: "TRUST_FUND",
      required_fields: ["date", "fund_or_trust_name"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Statement / Distribution Date" },
        fund_or_trust_name: { type: "string", label: "Trust / Managed Fund / ETF Name" },
        abn: { type: "string", label: "Trust / Fund ABN (11 digits)" },
        trust_type: { type: "select", options: ["managed_fund_etf", "family_discretionary_trust", "unit_trust"], default: "managed_fund_etf", label: "Trust / Fund Type" },
        non_primary_production_income: { type: "number", label: "Non-Primary Production Income (13U, AUD)" },
        franked_distributions: { type: "number", label: "Franked Distributions from Trusts (13C, AUD)" },
        franking_credits: { type: "number", label: "Franking Credits (13Q, AUD)" },
        discount_capital_gains: { type: "number", label: "Net Capital Gain Component (18A / AMMA, AUD)" },
        foreign_income: { type: "number", label: "Assessable Foreign Source Income (20E/20M, AUD)" },
        foreign_income_tax_offset: { type: "number", label: "Foreign Income Tax Offset / FITO (20O, AUD)" },
        tfn_withholding_credits: { type: "number", label: "TFN / ABN Amounts Withheld (13R, AUD)" },
        amit_cost_base_net_amount: { type: "number", label: "AMIT Cost Base Net Adjustment (Cost base note, AUD)" }
      }
    },
    cgt_disposal: {
      doc_type: "cgt_disposal",
      ato_category: "CGT",
      required_fields: ["date", "asset_name", "proceeds_aud", "cost_base_aud"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Disposal / Contract Date" },
        acquisition_date: { type: "date", format: "YYYY-MM-DD", label: "Acquisition Date (for >12m 50% CGT discount)" },
        asset_name: { type: "string", label: "Asset Name / Ticker / Property" },
        asset_type: { type: "select", options: ["shares_etf", "crypto", "property", "other"], default: "shares_etf", label: "Asset Type" },
        proceeds_aud: { type: "number", label: "Capital Proceeds (Sale Value, AUD)" },
        cost_base_aud: { type: "number", label: "Cost Base (Purchase + Stamp Duty/Brokerage, AUD)" },
        incidental_costs_aud: { type: "number", default: 0, label: "Selling / Incidental Costs (AUD)" },
        prior_year_capital_loss_aud: { type: "number", default: 0, label: "Prior-Year Net Capital Losses Applied (AUD)" },
        australian_resident_for_cgt: { type: "boolean", default: true, label: "Australian Tax Resident (eligible for 50% discount)?" },
        main_residence_exempt: { type: "boolean", default: false, label: "Main Residence Exemption Applies?" }
      }
    },
    rental_property: {
      doc_type: "rental_property",
      ato_category: "RENTAL",
      required_fields: ["date", "property_address", "gross_rent_aud"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Statement End Date" },
        property_address: { type: "string", label: "Rental Property Address" },
        ownership_percent: { type: "number", default: 100, label: "Your Ownership Share (%)" },
        weeks_rented: { type: "number", label: "Weeks Rented or Genuinely Available (0-52)" },
        gross_rent_aud: { type: "number", label: "Gross Rental Income (AUD)" },
        interest_on_loan_aud: { type: "number", default: 0, label: "Interest on Rental Loan (AUD)" },
        property_mgmt_fees_aud: { type: "number", default: 0, label: "Property Agent Fees & Commission (AUD)" },
        council_water_rates_aud: { type: "number", default: 0, label: "Council & Water Rates (AUD)" },
        insurance_strata_aud: { type: "number", default: 0, label: "Landlord Insurance & Body Corporate (AUD)" },
        repairs_maintenance_aud: { type: "number", default: 0, label: "Repairs & Maintenance (Not Capital Improvements, AUD)" },
        capital_works_div43_aud: { type: "number", default: 0, label: "Capital Works Deduction (Div 43, AUD)" },
        depreciation_div40_aud: { type: "number", default: 0, label: "Plant & Equipment Depreciation (Div 40, AUD)" },
        other_rental_expenses_aud: { type: "number", default: 0, label: "Other Deductible Rental Expenses (AUD)" }
      }
    },
    foreign_income: {
      doc_type: "foreign_income",
      ato_category: "FOREIGN_INCOME",
      required_fields: ["date", "source_country", "gross_foreign_amount", "currency"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Income / Payment Date" },
        source_country: { type: "string", label: "Source Country (e.g. USA, UK, Singapore)" },
        payer_name: { type: "string", label: "Payer / Broker / Employer" },
        income_type: { type: "select", options: ["foreign_dividends", "foreign_employment", "foreign_interest", "foreign_rental", "foreign_pension", "other"], default: "foreign_dividends", label: "Foreign Income Type" },
        currency: { type: "string", default: "USD", label: "Currency (USD/EUR/GBP/...)" },
        exchange_rate: { type: "number", label: "ATO Exchange Rate to AUD" },
        gross_foreign_amount: { type: "number", label: "Gross Foreign Income (Original Currency)" },
        foreign_tax_paid_amount: { type: "number", default: 0, label: "Foreign Tax Withheld / Paid (Original Currency)" }
      }
    },
    sole_trader: {
      doc_type: "sole_trader",
      ato_category: "SOLE_TRADER",
      required_fields: ["date", "business_name", "gross_business_income_aud"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Period / Statement End Date" },
        business_name: { type: "string", label: "Business / Trading Name (or Gig Platform)" },
        abn: { type: "string", label: "Your ABN (11 digits)" },
        business_type: { type: "select", options: ["freelance_consulting", "gig_economy_uber_delivery", "trades_services", "ecommerce_retail"], default: "freelance_consulting", label: "Business / Activity Type" },
        gross_business_income_aud: { type: "number", label: "Gross Business Income (Excl. GST if GST-reg, AUD)" },
        cost_of_sales_aud: { type: "number", default: 0, label: "Cost of Sales / Purchases (AUD)" },
        business_expenses_aud: { type: "number", default: 0, label: "General Operating Expenses (Software, Ins, Phone, AUD)" },
        motor_vehicle_business_aud: { type: "number", default: 0, label: "Business Motor Vehicle Expenses (AUD)" },
        home_office_business_aud: { type: "number", default: 0, label: "Home Office / Occupancy Business Portion (AUD)" },
        gst_registered: { type: "boolean", default: false, label: "Registered for GST?" },
        psi_applies: { type: "boolean", default: false, label: "Personal Services Income (PSI) Rules Apply?" }
      }
    },
    bank_dividends: {
      doc_type: "bank_dividends",
      ato_category: "BANK_DIVIDENDS",
      required_fields: ["date", "institution_or_company"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Statement / Payment Date" },
        institution_or_company: { type: "string", label: "Bank / ASX Company / Registry Name" },
        statement_type: { type: "select", options: ["bank_interest", "share_dividends"], default: "bank_interest", label: "Statement Type" },
        ownership_percent: { type: "number", default: 100, label: "Your Ownership Share (% — e.g. 50% for joint)" },
        gross_interest_aud: { type: "number", default: 0, label: "Gross Australian Bank Interest (Item 10, AUD)" },
        unfranked_dividends_aud: { type: "number", default: 0, label: "Unfranked Dividends (Item 11S, AUD)" },
        franked_dividends_aud: { type: "number", default: 0, label: "Franked Dividends (Item 11T, AUD)" },
        franking_credits_aud: { type: "number", default: 0, label: "Franking Credits (Item 11U, AUD)" },
        tfn_withholding_aud: { type: "number", default: 0, label: "TFN Amounts Withheld (10M / 11V, AUD)" }
      }
    },
    ess_statement: {
      doc_type: "ess_statement",
      ato_category: "ESS",
      required_fields: ["date", "employer_name", "discount_amount_aud"],
      fields: {
        date: { type: "date", format: "YYYY-MM-DD", label: "Statement / Taxing Point Date" },
        employer_name: { type: "string", label: "Employer / Issuer Name" },
        abn: { type: "string", label: "Employer ABN (11 digits)" },
        scheme_type: { type: "select", options: ["tax_deferred", "taxed_upfront_eligible", "taxed_upfront_not_eligible"], default: "tax_deferred", label: "ESS Scheme Type" },
        discount_amount_aud: { type: "number", label: "Assessable ESS Discount Amount (Item 12, AUD)" },
        tfn_withholding_aud: { type: "number", default: 0, label: "TFN Amounts Withheld from ESS (12C, AUD)" }
      }
    },
    passport: {
      doc_type: "passport",
      ato_category: "CONFIDENTIAL",
      required_fields: ["full_name", "passport_number", "nationality", "date_of_birth", "expiry_date"],
      fields: {
        full_name: { type: "string", label: "Full Name (as on Passport)" },
        passport_number: { type: "string", label: "Passport Number" },
        nationality: { type: "string", label: "Nationality" },
        date_of_birth: { type: "date", format: "YYYY-MM-DD", label: "Date of Birth" },
        expiry_date: { type: "date", format: "YYYY-MM-DD", label: "Expiry Date" }
      }
    }
  };

  // ================= INDEXEDDB LAYER (WITH SAFE IN-MEMORY FALLBACK) =================

  const memStores = { state: new Map(), records: new Map(), files: new Map(), evidence: new Map(), backups: new Map(), exports: new Map(), vault: new Map() };
  let useMemFallback = false;
  let dbPromise = null;

  function openDb() {
    if (useMemFallback) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === "undefined") {
      useMemFallback = true;
      return Promise.resolve(null);
    }
    dbPromise = new Promise((resolve) => {
      let settled = false;
      const fallback = () => {
        if (settled) return;
        settled = true;
        useMemFallback = true;
        resolve(null);
      };
      const timer = setTimeout(fallback, 2500);
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (ev) => {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains("state")) db.createObjectStore("state");
          if (!db.objectStoreNames.contains("records")) db.createObjectStore("records");
          if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
          if (!db.objectStoreNames.contains("evidence")) db.createObjectStore("evidence");
          if (!db.objectStoreNames.contains("backups")) db.createObjectStore("backups");
          if (!db.objectStoreNames.contains("exports")) db.createObjectStore("exports");
          if (!db.objectStoreNames.contains("vault")) db.createObjectStore("vault");
        };
        req.onsuccess = () => {
          if (settled) { try { req.result.close(); } catch {} return; }
          settled = true;
          clearTimeout(timer);
          resolve(req.result);
        };
        req.onerror = () => { clearTimeout(timer); fallback(); };
        req.onblocked = () => { clearTimeout(timer); fallback(); };
      } catch {
        clearTimeout(timer);
        fallback();
      }
    });
    return dbPromise;
  }

  async function idbGet(storeName, key) {
    const db = await openDb();
    if (!db) return memStores[storeName].get(key);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(storeName, key, val) {
    const db = await openDb();
    if (!db) { memStores[storeName].set(key, val); return; }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDelete(storeName, key) {
    const db = await openDb();
    if (!db) { memStores[storeName].delete(key); return; }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbEntriesByPrefix(storeName, prefix) {
    const db = await openDb();
    if (!db) {
      const out = [];
      for (const [k, v] of memStores[storeName].entries()) {
        if (String(k).startsWith(prefix)) out.push({ key: k, value: v });
      }
      return out;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const out = [];
      const req = store.openCursor();
      req.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (cursor) {
          if (String(cursor.key).startsWith(prefix)) {
            out.push({ key: cursor.key, value: cursor.value });
          }
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => reject(req.error);
    });
  }

  // ================= CRYPTO, TOTP & ZIP UTILITIES =================

  const encUtf8 = new TextEncoder();
  const decUtf8 = new TextDecoder("utf-8");

  function bytesToBase64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(b64 || "");
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function sha256Bytes(bytes) {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return new Uint8Array(hash);
  }

  async function sha256Hex(bytes) {
    const h = await sha256Bytes(bytes);
    return Array.from(h).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  function constantTimeEquals(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= (a[i] ^ b[i]);
    return diff === 0;
  }

  async function deriveMasterKey(passphrase, saltBytes) {
    const baseKey = await crypto.subtle.importKey(
      "raw", encUtf8.encode(passphrase || ""), { name: "PBKDF2" }, false, ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: saltBytes, iterations: 200000, hash: "SHA-256" }, baseKey, 256
    );
    const keyBytes = new Uint8Array(bits);
    const aesKey = await crypto.subtle.importKey(
      "raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]
    );
    return { keyBytes, aesKey };
  }

  async function aesGcmEncrypt(plainBytes, aesKey) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, plainBytes));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv, 0);
    out.set(ct, 12);
    return out;
  }

  async function aesGcmDecrypt(packedBytes, aesKey) {
    if (!packedBytes || packedBytes.length < 28) throw new Error("Invalid encrypted payload.");
    const iv = packedBytes.subarray(0, 12);
    const ct = packedBytes.subarray(12);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, ct);
    return new Uint8Array(plain);
  }

  function base32Encode(data) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let out = "", buffer = 0, bitsLeft = 0;
    for (let i = 0; i < data.length; i++) {
      buffer = (buffer << 8) | data[i];
      bitsLeft += 8;
      while (bitsLeft >= 5) {
        out += alphabet[(buffer >> (bitsLeft - 5)) & 31];
        bitsLeft -= 5;
      }
    }
    if (bitsLeft > 0) out += alphabet[(buffer << (5 - bitsLeft)) & 31];
    return out;
  }

  function currentTimeStep() {
    return Math.floor(Date.now() / 1000 / 30);
  }

  async function computeTotp(secretBytes, step) {
    const counter = new Uint8Array(8);
    let val = step;
    for (let i = 7; i >= 0; i--) {
      counter[i] = val & 0xff;
      val = Math.floor(val / 256);
    }
    const hmacKey = await crypto.subtle.importKey(
      "raw", secretBytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]
    );
    const hash = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, counter));
    const offset = hash[hash.length - 1] & 0x0f;
    const binary = ((hash[offset] & 0x7f) << 24)
      | ((hash[offset + 1] & 0xff) << 16)
      | ((hash[offset + 2] & 0xff) << 8)
      | (hash[offset + 3] & 0xff);
    return String(binary % 1000000).padStart(6, "0");
  }

  async function verifyTotp(secretBytes, code) {
    const cleaned = String(code || "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleaned)) return false;
    const step = currentTimeStep();
    for (let d = -1; d <= 1; d++) {
      if ((await computeTotp(secretBytes, step + d)) === cleaned) return true;
    }
    return false;
  }

  // Minimal CRC-32 + Store-mode ZIP creator (0 external libraries, valid .zip everywhere)
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipBytes(entries) {
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;
    const now = new Date();
    const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

    for (const ent of entries) {
      const nameBytes = encUtf8.encode(ent.name);
      const data = ent.bytes instanceof Uint8Array ? ent.bytes : encUtf8.encode(String(ent.bytes || ""));
      const crc = crc32(data);

      const lh = new Uint8Array(30 + nameBytes.length);
      const lhv = new DataView(lh.buffer);
      lhv.setUint32(0, 0x04034b50, true);
      lhv.setUint16(4, 20, true);
      lhv.setUint16(6, 0x0800, true); // UTF-8 flag
      lhv.setUint16(8, 0, true); // Store (no compression)
      lhv.setUint16(10, dosTime, true);
      lhv.setUint16(12, dosDate, true);
      lhv.setUint32(14, crc, true);
      lhv.setUint32(18, data.length, true);
      lhv.setUint32(22, data.length, true);
      lhv.setUint16(26, nameBytes.length, true);
      lhv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);
      localChunks.push(lh, data);

      const ch = new Uint8Array(46 + nameBytes.length);
      const chv = new DataView(ch.buffer);
      chv.setUint32(0, 0x02014b50, true);
      chv.setUint16(4, 20, true);
      chv.setUint16(6, 20, true);
      chv.setUint16(8, 0x0800, true);
      chv.setUint16(10, 0, true);
      chv.setUint16(12, dosTime, true);
      chv.setUint16(14, dosDate, true);
      chv.setUint32(16, crc, true);
      chv.setUint32(20, data.length, true);
      chv.setUint32(24, data.length, true);
      chv.setUint16(28, nameBytes.length, true);
      chv.setUint16(30, 0, true);
      chv.setUint16(32, 0, true);
      chv.setUint16(34, 0, true);
      chv.setUint16(36, 0, true);
      chv.setUint32(38, 0, true);
      chv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centralChunks.push(ch);

      offset += lh.length + data.length;
    }

    const centralSize = centralChunks.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + centralSize + 22;
    const zip = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of localChunks) { zip.set(c, pos); pos += c.length; }
    for (const c of centralChunks) { zip.set(c, pos); pos += c.length; }
    zip.set(eocd, pos);
    return zip;
  }

  // ================= HELPERS =================

  function safeSlug(raw, fallback) {
    if (!raw || !String(raw).trim()) return fallback;
    let c = String(raw).trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "");
    if (c.length > 40) c = c.slice(0, 40);
    return c || fallback;
  }

  function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
  function round1(n) { return Math.round((Number(n) + Number.EPSILON) * 10) / 10; }
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function getNullableNum(d, key) {
    if (!d || d[key] === null || d[key] === undefined || d[key] === "") return null;
    const n = Number(d[key]);
    return Number.isFinite(n) ? n : null;
  }

  function getNum(d, key, fb) {
    const v = getNullableNum(d, key);
    return v === null ? fb : v;
  }

  function getExt(name) {
    const m = String(name || "").match(/(\.[a-zA-Z0-9]+)$/);
    return m ? m[1].toLowerCase() : "";
  }

  function getBaseNameNoExt(name) {
    const base = String(name || "").split(/[\\/]/).pop() || "doc";
    const idx = base.lastIndexOf(".");
    return idx > 0 ? base.slice(0, idx) : base;
  }

  function getMimeType(ext) {
    switch ((ext || "").toLowerCase()) {
      case ".png": return "image/png";
      case ".jpg": case ".jpeg": return "image/jpeg";
      case ".bmp": return "image/bmp";
      case ".webp": return "image/webp";
      case ".pdf": return "application/pdf";
      case ".txt": return "text/plain; charset=utf-8";
      case ".csv": return "text/csv; charset=utf-8";
      case ".json": return "application/json; charset=utf-8";
      case ".zip": return "application/zip";
      default: return "application/octet-stream";
    }
  }

  function utcStamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}_${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function randomHex(nBytes) {
    const b = crypto.getRandomValues(new Uint8Array(nBytes));
    return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  function csvEsc(s) {
    return s == null ? '""' : '"' + String(s).replace(/"/g, '""') + '"';
  }

  // ================= ATO ENGINE CLASS =================

  class BrowserAtoEngine {
    constructor() {
      this.vaultSessions = {}; // profile -> { keyBytes, aesKey, expiresAt }
      this.initialized = false;
      this.blobUrls = new Map();
    }

    async init() {
      if (this.initialized) return;
      await openDb();
      let profiles = await idbGet("state", "profiles");
      if (!Array.isArray(profiles) || profiles.length === 0) {
        profiles = ["personal"];
        await idbPut("state", "profiles", profiles);
      }
      let rules = await idbGet("state", "rules");
      if (!rules) {
        rules = clone(DEFAULT_RULES);
        for (const fy of ["FY2025-26", "FY2024-25"]) {
          try {
            const resp = await fetch(`/rules/${fy}.json`, { cache: "no-store" });
            if (resp.ok && (resp.headers.get("content-type") || "").includes("json")) {
              const r = await resp.json();
              if (r && r.financial_year) rules[r.financial_year] = r;
            }
          } catch {}
        }
        await idbPut("state", "rules", rules);
      } else {
        // Non-destructive schema upgrade for existing browser users (preserves verified status & custom rates)
        let rulesChanged = false;
        for (const fy of Object.keys(rules)) {
          const r = rules[fy];
          r.mytax_mapping = r.mytax_mapping || {};
          for (const [k, v] of Object.entries(FULL_MYTAX_MAPPING)) {
            if (!r.mytax_mapping[k]) { r.mytax_mapping[k] = clone(v); rulesChanged = true; }
          }
          if (!Array.isArray(r.sources) || r.sources.length < FULL_ATO_SOURCES.length) {
            r.sources = clone(FULL_ATO_SOURCES); rulesChanged = true;
          }
          r.rates = r.rates || {};
          if (r.rates.cgt_discount_rate == null) { r.rates.cgt_discount_rate = 0.50; rulesChanged = true; }
          if (r.rates.fito_no_calc_limit_aud == null) { r.rates.fito_no_calc_limit_aud = 1000.0; rulesChanged = true; }
          if (r.rates.medicare_levy_rate == null) { r.rates.medicare_levy_rate = 0.02; rulesChanged = true; }
          if (r.rates.mls_single_threshold_aud == null) {
            const is2425 = fy === "FY2024-25";
            r.rates.mls_single_threshold_aud = is2425 ? 97000 : 101000;
            r.rates.mls_tier2_threshold_aud = is2425 ? 113000 : 118000;
            r.rates.mls_tier3_threshold_aud = is2425 ? 151000 : 158000;
            r.rates.help_min_threshold_aud = is2425 ? 54435 : 67000;
            r.rates.gst_registration_threshold_aud = 75000;
            rulesChanged = true;
          }
        }
        if (rulesChanged) await idbPut("state", "rules", rules);
      }
      let templates = await idbGet("state", "templates");
      if (!templates) {
        templates = clone(DEFAULT_TEMPLATES);
        for (const key of Object.keys(DEFAULT_TEMPLATES)) {
          try {
            const resp = await fetch(`/templates/${key}.template.json`, { cache: "no-store" });
            if (resp.ok && (resp.headers.get("content-type") || "").includes("json")) {
              const t = await resp.json();
              if (t && t.doc_type) templates[t.doc_type] = t;
            }
          } catch {}
        }
        await idbPut("state", "templates", templates);
      } else {
        let tplChanged = false;
        for (const [key, def] of Object.entries(DEFAULT_TEMPLATES)) {
          if (!templates[key]) { templates[key] = clone(def); tplChanged = true; }
        }
        if (templates.receipt_expense && (!templates.receipt_expense.allowed_categories || templates.receipt_expense.allowed_categories.length < 11)) {
          templates.receipt_expense.allowed_categories = clone(DEFAULT_TEMPLATES.receipt_expense.allowed_categories);
          tplChanged = true;
        }
        if (tplChanged) await idbPut("state", "templates", templates);
      }
      await this.ensureProfile("personal");
      this.initialized = true;
    }

    async ensureProfile(profile) {
      const slug = safeSlug(profile, "personal");
      const profiles = (await idbGet("state", "profiles")) || ["personal"];
      if (!profiles.includes(slug)) {
        profiles.push(slug);
        await idbPut("state", "profiles", profiles);
      }
      let idx = await idbGet("state", `index::${slug}`);
      if (!idx) {
        idx = {
          profile: slug,
          created_at: new Date().toISOString(),
          hashes: {},
          confidential_fields_available: [],
          financial_years: ["FY2025-26", "FY2024-25"]
        };
        await idbPut("state", `index::${slug}`, idx);
      }
      return slug;
    }

    async getIndex(profile) {
      const slug = await this.ensureProfile(profile);
      return await idbGet("state", `index::${slug}`);
    }

    async saveIndex(profile, idx) {
      const slug = safeSlug(profile, "personal");
      await idbPut("state", `index::${slug}`, idx);
    }

    async logAudit(profile, action, target, detail, alert) {
      const slug = safeSlug(profile, "personal");
      const logs = (await idbGet("state", `audit::${slug}`)) || [];
      logs.push({
        timestamp: new Date().toISOString(),
        action,
        target: target || "",
        detail: detail || "",
        alert: !!alert
      });
      if (logs.length > 500) logs.splice(0, logs.length - 500);
      await idbPut("state", `audit::${slug}`, logs);
    }

    async getAuditLogs(profile, limit) {
      const slug = safeSlug(profile, "personal");
      const logs = (await idbGet("state", `audit::${slug}`)) || [];
      return logs.slice(-limit).reverse();
    }

    async getRulesMap() {
      return (await idbGet("state", "rules")) || clone(DEFAULT_RULES);
    }

    async getAllRules() {
      const map = await this.getRulesMap();
      return Object.values(map).sort((a, b) => String(b.financial_year).localeCompare(String(a.financial_year)));
    }

    async getRule(fy) {
      const map = await this.getRulesMap();
      return map[fy] || null;
    }

    async getAllTemplates() {
      return (await idbGet("state", "templates")) || clone(DEFAULT_TEMPLATES);
    }

    async listProfiles() {
      return (await idbGet("state", "profiles")) || ["personal"];
    }

    async listFinancialYears(profile) {
      const set = new Set(Object.keys(await this.getRulesMap()));
      const idx = await this.getIndex(profile);
      for (const y of (idx.financial_years || [])) set.add(y);
      if (set.size === 0) { set.add("FY2024-25"); set.add("FY2025-26"); }
      return Array.from(set).sort().reverse();
    }

    async ensureFy(profile, fy) {
      const idx = await this.getIndex(profile);
      if (!idx.financial_years) idx.financial_years = [];
      if (!idx.financial_years.includes(fy)) {
        idx.financial_years.push(fy);
        await this.saveIndex(profile, idx);
      }
    }

    async createFinancialYear(profile, startYear) {
      const sy = Number(startYear);
      if (!Number.isInteger(sy) || sy < 2018 || sy > 2040) {
        throw new Error("Start year must be between 2018 and 2040.");
      }
      const fy = `FY${sy}-${String((sy + 1) % 100).padStart(2, "0")}`;
      await this.ensureFy(profile, fy);
      const rules = await this.getRulesMap();
      if (!rules[fy]) {
        const all = await this.getAllRules();
        const base = all.length > 0 ? clone(all[0]) : clone(DEFAULT_RULES["FY2025-26"]);
        base.financial_year = fy;
        base.start_date = `${sy}-07-01`;
        base.end_date = `${sy + 1}-06-30`;
        base.status = "unverified";
        base.verified_by = null;
        base.verified_at = null;
        base.last_checked = null;
        base.notes = `Newly created financial year: UNVERIFIED. Check ATO.gov.au rates for ${fy} and complete the verification checklist before calculations run.`;
        rules[fy] = base;
        await idbPut("state", "rules", rules);
      }
      await this.logAudit(profile, "FY_CREATED", fy, `Created financial year ${fy} (rules set to unverified).`, false);
      return {
        financial_year: fy,
        rule: await this.getRule(fy),
        financial_years: await this.listFinancialYears(profile)
      };
    }

    async verifyRule(profile, fy, verifiedBy, updatedRates) {
      const rules = await this.getRulesMap();
      const rule = rules[fy];
      if (!rule) throw new Error("ATO rules file not found for " + fy);
      if (updatedRates && typeof updatedRates === "object") {
        rule.rates = Object.assign({}, rule.rates || {}, updatedRates);
      }
      rule.status = "verified";
      rule.verified_by = (verifiedBy && String(verifiedBy).trim()) || "owner";
      rule.verified_at = new Date().toISOString();
      rule.last_checked = todayIso();
      rules[fy] = rule;
      await idbPut("state", "rules", rules);
      await this.logAudit(profile, "RULE_VERIFIED", fy, `User completed ATO verification checklist and confirmed rules for ${fy}`, false);
      await this.reevaluateFyRecords(profile, fy);
      return rule;
    }

    // ================= BROWSER ENCRYPTED VAULT (PBKDF2-SHA256 + AES-256-GCM + RFC 6238 TOTP) =================

    isVaultUnlocked(profile) {
      const slug = safeSlug(profile, "personal");
      const s = this.vaultSessions[slug];
      if (s && s.expiresAt > Date.now()) return true;
      delete this.vaultSessions[slug];
      return false;
    }

    getActiveVaultKey(profile) {
      const slug = safeSlug(profile, "personal");
      const s = this.vaultSessions[slug];
      if (s && s.expiresAt > Date.now()) {
        s.expiresAt = Date.now() + 5 * 60 * 1000;
        return s.aesKey;
      }
      throw new Error("Encrypted Browser Vault is locked. Unlock with Passphrase + TOTP first.");
    }

    async lockVault(profile) {
      const slug = safeSlug(profile, "personal");
      delete this.vaultSessions[slug];
      await this.logAudit(slug, "CONFIDENTIAL_LOCKED_MANUAL", "BrowserVault", "User locked confidential vault.", false);
    }

    async getVaultStatus(profile) {
      const slug = await this.ensureProfile(profile);
      const meta = await idbGet("vault", `${slug}::meta`);
      const idx = await this.getIndex(slug);
      let isLockedOut = false;
      let lockedUntil = null;
      if (meta && meta.locked_until) {
        const lu = Date.parse(meta.locked_until);
        if (!Number.isNaN(lu) && lu > Date.now()) {
          isLockedOut = true;
          lockedUntil = meta.locked_until;
        }
      }
      return {
        initialized: !!meta,
        unlocked: this.isVaultUnlocked(slug),
        external_vault_path: `Browser IndexedDB (Isolated Vault Store · profile: ${slug})`,
        isolated_outside_workspace: true,
        browser_local: true,
        dpapi_enabled: false,
        totp_enabled: true,
        locked_until: lockedUntil,
        failed_attempts: meta ? (meta.failed_attempts || 0) : 0,
        is_locked_out: isLockedOut,
        available_fields: idx.confidential_fields_available || []
      };
    }

    async setupVault(profile, passphrase) {
      if (!passphrase || passphrase.length < 12) {
        throw new Error("Master Passphrase must be at least 12 characters to resist offline brute-force.");
      }
      const slug = await this.ensureProfile(profile);
      const salt = crypto.getRandomValues(new Uint8Array(32));
      const totpSecret = crypto.getRandomValues(new Uint8Array(20));
      const totpBase32 = base32Encode(totpSecret);

      const { keyBytes, aesKey } = await deriveMasterKey(passphrase, salt);
      const verifier = await sha256Bytes(keyBytes);
      const totpSecretEnc = await aesGcmEncrypt(totpSecret, aesKey);

      const recoveryCodes = [];
      const recoveryHashes = [];
      for (let i = 0; i < 5; i++) {
        const raw = randomHex(6).toUpperCase();
        const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
        recoveryCodes.push(formatted);
        recoveryHashes.push(await sha256Hex(encUtf8.encode(formatted)));
      }

      const meta = {
        version: 2,
        kdf: "PBKDF2-SHA256-200000+AES-256-GCM",
        salt_b64: bytesToBase64(salt),
        verifier_b64: bytesToBase64(verifier),
        totp_secret_enc_b64: bytesToBase64(totpSecretEnc),
        recovery_hashes: recoveryHashes,
        failed_attempts: 0,
        locked_until: "",
        created_at: new Date().toISOString()
      };
      await idbPut("vault", `${slug}::meta`, meta);
      this.vaultSessions[slug] = { keyBytes, aesKey, expiresAt: Date.now() + 5 * 60 * 1000 };
      await this.logAudit(slug, "CONFIDENTIAL_SETUP", "BrowserVault", "Initialised browser-local encrypted vault (200k PBKDF2-SHA256 + AES-256-GCM + RFC 6238 TOTP).", true);

      const status = await this.getVaultStatus(slug);
      status.totp_secret_base32 = totpBase32;
      status.otpauth_uri = `otpauth://totp/ATO-Tax-Assistant:${encodeURIComponent(slug)}?secret=${totpBase32}&issuer=ATO-Tax-Assistant`;
      status.recovery_codes = recoveryCodes;
      status.current_totp_demo_hint = await computeTotp(totpSecret, currentTimeStep());
      return status;
    }

    async authenticateVault(profile, passphrase, totpOrRecoveryCode, reason) {
      const slug = await this.ensureProfile(profile);
      const meta = await idbGet("vault", `${slug}::meta`);
      if (!meta) throw new Error("Encrypted confidential vault has not been set up yet.");

      if (meta.locked_until) {
        const lu = Date.parse(meta.locked_until);
        if (!Number.isNaN(lu) && lu > Date.now()) {
          const secLeft = Math.ceil((lu - Date.now()) / 1000);
          throw new Error(`Vault UI cooldown active (${secLeft}s remaining).`);
        }
      }

      const salt = base64ToBytes(meta.salt_b64);
      const expectedVerifier = base64ToBytes(meta.verifier_b64);
      const { keyBytes, aesKey } = await deriveMasterKey(passphrase || "", salt);
      const candidateVerifier = await sha256Bytes(keyBytes);
      const passOk = constantTimeEquals(candidateVerifier, expectedVerifier);

      let totpOk = false;
      let usedRecovery = false;
      if (passOk) {
        const totpSecret = await aesGcmDecrypt(base64ToBytes(meta.totp_secret_enc_b64), aesKey);
        totpOk = await verifyTotp(totpSecret, totpOrRecoveryCode);
        if (!totpOk && totpOrRecoveryCode && Array.isArray(meta.recovery_hashes)) {
          const attemptHash = await sha256Hex(encUtf8.encode(String(totpOrRecoveryCode).trim().toUpperCase()));
          const idx = meta.recovery_hashes.indexOf(attemptHash);
          if (idx >= 0) {
            meta.recovery_hashes.splice(idx, 1);
            totpOk = true;
            usedRecovery = true;
          }
        }
      }

      if (!passOk || !totpOk) {
        const fails = (meta.failed_attempts || 0) + 1;
        meta.failed_attempts = fails;
        if (fails >= 3) {
          meta.locked_until = new Date(Date.now() + 5 * 60 * 1000).toISOString();
          meta.failed_attempts = 0;
          await idbPut("vault", `${slug}::meta`, meta);
          await this.logAudit(slug, "CONFIDENTIAL_LOCKED", "BrowserVault", "SECURITY ALERT: 3 failed Passphrase/TOTP attempts -> 5-min cooldown.", true);
          throw new Error("3 failed attempts! Vault cooldown activated for 5 minutes.");
        }
        await idbPut("vault", `${slug}::meta`, meta);
        await this.logAudit(slug, "CONFIDENTIAL_FAILED", "BrowserVault", `Failed Passphrase/TOTP attempt (${fails}/3). Reason: ${reason || ""}`, true);
        throw new Error(`Invalid Passphrase or 6-digit TOTP code (attempt ${fails}/3).`);
      }

      meta.failed_attempts = 0;
      meta.locked_until = "";
      await idbPut("vault", `${slug}::meta`, meta);
      this.vaultSessions[slug] = { keyBytes, aesKey, expiresAt: Date.now() + 5 * 60 * 1000 };
      await this.logAudit(
        slug, "CONFIDENTIAL_UNLOCKED", "BrowserVault",
        `ACCESS ALERT: Encrypted vault unlocked${usedRecovery ? " (via single-use recovery code)" : " (Passphrase + TOTP)"}. Reason: ${reason || "Access"}`,
        true
      );
      return aesKey;
    }

    async saveConfidentialData(profile, category, fields, passphrase, totp) {
      const slug = await this.ensureProfile(profile);
      const aesKey = await this.authenticateVault(slug, passphrase, totp, "Save confidential data: " + category);
      const safeCat = safeSlug(category, "passport");
      const enc = await aesGcmEncrypt(encUtf8.encode(JSON.stringify(fields || {})), aesKey);
      await idbPut("vault", `${slug}::cat::${safeCat}`, enc);
      await this.updateConfidentialIndex(slug, safeCat, fields || {});
      await this.logAudit(slug, "CONFIDENTIAL_SAVED", `BrowserVault/${safeCat}`, `Encrypted (AES-256-GCM) and saved ${Object.keys(fields || {}).length} fields in isolated vault store.`, true);
      return { saved: true, category: safeCat, masked_preview: this.maskDict(fields || {}) };
    }

    async readConfidentialData(profile, category, passphrase, totp, reason) {
      const slug = await this.ensureProfile(profile);
      const aesKey = await this.authenticateVault(slug, passphrase, totp, reason || `Read BrowserVault/${category}`);
      const safeCat = safeSlug(category, "passport");
      const enc = await idbGet("vault", `${slug}::cat::${safeCat}`);
      if (!enc) return {};
      const plain = await aesGcmDecrypt(enc, aesKey);
      return JSON.parse(decUtf8.decode(plain));
    }

    async fillPlaceholdersFromPassport(profile, templateText, passphrase, totp, reason) {
      const slug = await this.ensureProfile(profile);
      const passportData = await this.readConfidentialData(slug, "passport", passphrase, totp, `Authorised local fill from passport vault: ${reason || "Fill form"}`);
      let tfnData = {};
      const tfnEnc = await idbGet("vault", `${slug}::cat::tfn_mygov`);
      if (tfnEnc) {
        const aesKey = this.getActiveVaultKey(slug);
        tfnData = JSON.parse(decUtf8.decode(await aesGcmDecrypt(tfnEnc, aesKey)));
      }
      let filled = String(templateText || "");
      const usedFields = [];
      for (const [k, v] of Object.entries(passportData)) {
        const tok = `{{passport.${k}}}`;
        if (filled.includes(tok) && v != null) {
          filled = filled.split(tok).join(String(v));
          usedFields.push(`passport.${k}`);
        }
      }
      for (const [k, v] of Object.entries(tfnData)) {
        const tok = `{{tfn_mygov.${k}}}`;
        if (filled.includes(tok) && v != null) {
          filled = filled.split(tok).join(String(v));
          usedFields.push(`tfn_mygov.${k}`);
        }
      }
      await this.logAudit(slug, "PASSPORT_FILL_AUTHORIZED", "BrowserVault/passport", `Authorised local placeholder fill (0 AI tokens) for: ${usedFields.join(", ")}`, true);
      return { filled_text: filled, used_fields: usedFields, tokens_used: 0 };
    }

    async updateConfidentialIndex(profile, category, fields) {
      const idx = await this.getIndex(profile);
      const list = Array.isArray(idx.confidential_fields_available) ? idx.confidential_fields_available : [];
      for (const [k, v] of Object.entries(fields || {})) {
        if (v != null && String(v).trim() !== "") {
          const name = `${category}.${k}`;
          if (!list.includes(name)) list.push(name);
        }
      }
      idx.confidential_fields_available = list;
      await this.saveIndex(profile, idx);
    }

    maskDict(fields) {
      const out = {};
      for (const [k, v] of Object.entries(fields || {})) {
        const s = v == null ? "" : String(v);
        out[k] = s.length <= 3 ? "***" : "*".repeat(s.length - 3) + s.slice(-3);
      }
      return out;
    }

    // ================= IMAGE QUALITY, PDF FLATEDECODE & SENSITIVE REDACTION =================

    async checkImageQuality(bytes, ext) {
      const res = { checked: false, quality_ok: true, issues: [], metrics: {} };
      if (![".jpg", ".jpeg", ".png", ".bmp", ".webp"].includes(ext)) return res;
      try {
        const blob = new Blob([bytes], { type: getMimeType(ext) });
        const bmp = await createImageBitmap(blob);
        res.checked = true;
        res.metrics.width = bmp.width;
        res.metrics.height = bmp.height;
        if (bmp.width < 380 || bmp.height < 280) {
          res.issues.push(`Image resolution too low (${bmp.width}x${bmp.height}px); text may be unreadable.`);
        }
        const cw = Math.min(bmp.width, 240);
        const ch = Math.min(bmp.height, 240);
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0, cw, ch);
        bmp.close();
        const data = ctx.getImageData(0, 0, cw, ch).data;

        const stepX = Math.max(1, Math.floor(cw / 120));
        const stepY = Math.max(1, Math.floor(ch / 120));
        let sumLum = 0, sumGrad = 0, count = 0, gradCount = 0;
        const lumAt = (x, y) => {
          const i = (y * cw + x) * 4;
          return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        };
        for (let y = stepY; y < ch - stepY; y += stepY) {
          for (let x = stepX; x < cw - stepX; x += stepX) {
            const l = lumAt(x, y);
            sumLum += l; count++;
            sumGrad += Math.abs(l - lumAt(x + stepX, y)) + Math.abs(l - lumAt(x, y + stepY));
            gradCount++;
          }
        }
        const avgLum = count > 0 ? sumLum / count : 128;
        const avgGrad = gradCount > 0 ? sumGrad / gradCount : 15;
        res.metrics.brightness = round1(avgLum);
        res.metrics.sharpness = round2(avgGrad);
        if (avgLum < 35) res.issues.push(`Image is too dark (brightness ${Math.round(avgLum)}/255). Please retake in better lighting.`);
        if (avgLum > 248) res.issues.push("Image is overexposed or nearly blank.");
        if (avgGrad < 3.5) res.issues.push(`Image appears blurry or low-contrast (sharpness=${round2(avgGrad)}). Please retake a sharper photo.`);
      } catch (e) {
        res.issues.push("Unable to read valid image file: " + e.message);
      }
      res.quality_ok = res.issues.length === 0;
      return res;
    }

    async inflateZlib(slice) {
      if (typeof DecompressionStream === "undefined") return null;
      try {
        const ds = new DecompressionStream("deflate");
        const writer = ds.writable.getWriter();
        writer.write(slice);
        writer.close();
        const buf = await new Response(ds.readable).arrayBuffer();
        return new Uint8Array(buf);
      } catch {
        try {
          const ds = new DecompressionStream("deflate-raw");
          const writer = ds.writable.getWriter();
          writer.write(slice.subarray(2));
          writer.close();
          const buf = await new Response(ds.readable).arrayBuffer();
          return new Uint8Array(buf);
        } catch {
          return null;
        }
      }
    }

    extractPdfTextOperators(chunk, outArr) {
      const re = /\(([^()\\]{1,200})\)/g;
      let m;
      while ((m = re.exec(chunk)) !== null) {
        const s = m[1];
        if (/[A-Za-z0-9$.,:/%-]+/.test(s)) outArr.push(s);
      }
    }

    async extractLocalText(bytes, ext) {
      if (ext === ".txt" || ext === ".csv") return decUtf8.decode(bytes);
      if (ext === ".pdf") {
        let latin = "";
        const chunkSz = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSz) {
          latin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSz));
        }
        const out = [];
        let pos = 0;
        while (pos < bytes.length) {
          const sIdx = latin.indexOf("stream", pos);
          if (sIdx < 0) break;
          let dStart = sIdx + 6;
          if (dStart < bytes.length && bytes[dStart] === 13) dStart++;
          if (dStart < bytes.length && bytes[dStart] === 10) dStart++;
          const eIdx = latin.indexOf("endstream", dStart);
          if (eIdx < 0) break;
          const len = eIdx - dStart;
          if (len > 4 && len < 2 * 1024 * 1024) {
            if (bytes[dStart] === 0x78 && (bytes[dStart + 1] === 0x9c || bytes[dStart + 1] === 0x01 || bytes[dStart + 1] === 0xda)) {
              const dec = await this.inflateZlib(bytes.subarray(dStart, eIdx));
              if (dec) {
                let decLatin = "";
                for (let i = 0; i < dec.length; i += chunkSz) {
                  decLatin += String.fromCharCode.apply(null, dec.subarray(i, i + chunkSz));
                }
                this.extractPdfTextOperators(decLatin, out);
              }
            } else {
              this.extractPdfTextOperators(latin.slice(dStart, eIdx), out);
            }
          }
          pos = eIdx + 9;
        }
        if (out.join(" ").length < 10) this.extractPdfTextOperators(latin, out);
        return out.join(" ").trim();
      }
      return "";
    }

    detectAndMaskSensitive(text) {
      if (!text) return { detected: false, masked_text: "" };
      let detected = false;
      let masked = String(text);
      masked = masked.replace(/(TFN|Tax File Number)\s*[:#-]?\s*(\d{3}[\s-]?\d{3}[\s-]?\d{3})/gi, (_, lbl, num) => {
        detected = true;
        const d = num.replace(/\D/g, "");
        return `${lbl}: ***-***-${d.slice(-3) || "***"} [REDACTED->EncryptedVault]`;
      });
      masked = masked.replace(/(BSB)\s*[:#-]?\s*(\d{3}[\s-]?\d{3})/gi, () => {
        detected = true;
        return "BSB: ***-*** [REDACTED]";
      });
      masked = masked.replace(/(Account(?:\s*(?:No|Number))?|Acc)\s*[:#-]?\s*(\d{6,10})/gi, (_, lbl, n) => {
        detected = true;
        return `${lbl}: ****${n.slice(-3)} [REDACTED]`;
      });
      masked = masked.replace(/(Passport(?:\s*(?:No|Number))?)\s*[:#-]?\s*([A-Z]{1,2}\d{6,8})/gi, (_, lbl) => {
        detected = true;
        return `${lbl}: {{passport.passport_number}} [REDACTED]`;
      });
      return { detected, masked_text: masked };
    }

    findFirstDate(text) {
      if (!text) return null;
      const mIso = String(text).match(/\b(20\d{2})[-/](0[1-9]|1[0-2])[-/](0[1-9]|[12]\d|3[01])\b/);
      if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
      const mAu = String(text).match(/\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b/);
      if (mAu) return `${mAu[3]}-${mAu[2].padStart(2, "0")}-${mAu[1].padStart(2, "0")}`;
      return null;
    }

    parsePassportText(text) {
      const f = {};
      if (!text || !text.trim()) return f;
      const mName = text.match(/(?:Full\s*Name|Name)\s*[:\-]\s*([^\r\n]+)/i);
      if (mName) f.full_name = mName[1].trim();
      const mNo = text.match(/(?:Passport\s*(?:No|Number)?)\s*[:\-]\s*([A-Z0-9]{6,12})/i);
      if (mNo) f.passport_number = mNo[1].trim();
      const mNat = text.match(/(?:Nationality)\s*[:\-]\s*([^\r\n]+)/i);
      if (mNat) f.nationality = mNat[1].trim();
      const mDob = text.match(/(?:Date\s*of\s*Birth|DOB)\s*[:\-]\s*([0-9/\-]{8,10})/i);
      if (mDob) f.date_of_birth = this.findFirstDate(mDob[1].trim()) || mDob[1].trim();
      const mExp = text.match(/(?:Expiry\s*Date|Date\s*of\s*Expiry)\s*[:\-]\s*([0-9/\-]{8,10})/i);
      if (mExp) f.expiry_date = this.findFirstDate(mExp[1].trim()) || mExp[1].trim();
      return f;
    }

    extractLine(text, re) {
      if (!text) return null;
      const m = text.match(re);
      return (m && m[1] && m[1].trim()) ? m[1].trim() : null;
    }

    extractNumber(text, re) {
      if (!text) return null;
      const m = text.match(re);
      if (!m || !m[1]) return null;
      const n = Number(m[1].replace(/,/g, "").trim());
      return Number.isFinite(n) ? n : null;
    }

    guessAtoEffectiveLife(text) {
      if (!text) return null;
      if (/\b(laptop|macbook|notebook|ipad|tablet|mobile\s*phone|iphone)\b/i.test(text)) return 2.0;
      if (/\b(desktop|monitor|computer|printer)\b/i.test(text)) return 4.0;
      if (/\b(chair)\b/i.test(text)) return 10.0;
      if (/\b(desk)\b/i.test(text)) return 20.0;
      return null;
    }

    localExtractFields(docType, atoCategory, text, filename) {
      const fields = {};
      const conf = {};
      const hasText = !!(text && text.trim());
      const date = hasText ? this.findFirstDate(text) : this.findFirstDate(filename);
      fields.date = date || null;
      conf.date = date ? (hasText ? 0.92 : 0.70) : 0.0;

      if (hasText) {
        const mAbn = text.match(/ABN\s*[:#-]?\s*([\d\s]{11,16})/i);
        if (mAbn) {
          const digits = mAbn[1].replace(/\D/g, "");
          if (digits.length >= 11) { fields.abn = digits.slice(0, 11); conf.abn = 0.95; }
        }
      }

      if (docType === "payslip") {
        fields.employer_name = this.extractLine(text, /(?:Employer|Company|From)\s*[:\-]\s*([^\r\n]+)/i);
        conf.employer_name = fields.employer_name != null ? 0.90 : 0.0;
        fields.gross_pay = this.extractNumber(text, /(?:Gross\s*(?:Pay|Earnings|Income)?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        conf.gross_pay = fields.gross_pay != null ? 0.95 : 0.0;
        fields.tax_withheld = this.extractNumber(text, /(?:PAYG\s*Tax|Tax\s*Withheld|Tax)\s*[:\-]?\s*-?\$?\s*([\d,]+\.\d{2})/i);
        conf.tax_withheld = fields.tax_withheld != null ? 0.95 : 0.0;
        fields.net_pay = this.extractNumber(text, /(?:Net\s*Pay|Take\s*Home)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        conf.net_pay = fields.net_pay != null ? 0.95 : 0.0;
        fields.superannuation = this.extractNumber(text, /(?:Super(?:annuation)?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        conf.superannuation = fields.superannuation != null ? 0.90 : 0.0;
      } else if (docType === "car_d1") {
        const isLogbook = /\b(logbook|running\s*costs|odometer)\b/i.test(text || "");
        fields.method = isLogbook ? "logbook" : "cents_per_km";
        conf.method = 0.85;
        fields.description = this.extractLine(text, /(?:Purpose|Trip|Description|Route)\s*[:\-]\s*([^\r\n]+)/i);
        conf.description = fields.description != null ? 0.88 : 0.0;
        fields.kilometres = this.extractNumber(text, /(?:Kilometres|Distance|Total\s*km|Business\s*km|km)\s*[:\-]?\s*([\d,]+(?:\.\d+)?)/i);
        conf.kilometres = fields.kilometres != null ? 0.90 : 0.0;
        fields.logbook_business_use_percent = this.extractNumber(text, /(?:Business\s*Use|Logbook\s*%)\s*[:\-]?\s*(\d{1,3}(?:\.\d+)?)\s*%/i);
        fields.logbook_total_running_costs = this.extractNumber(text, /(?:Total\s*Running\s*Costs|Car\s*Expenses)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        fields.vehicle_rego = this.extractLine(text, /(?:Rego|Registration|Plate)\s*[:\-]\s*([A-Z0-9\-]+)/i);
      } else if (docType === "wfh_d5") {
        fields.period_label = this.extractLine(text, /(?:Period|Month|Quarter)\s*[:\-]\s*([^\r\n]+)/i);
        conf.period_label = fields.period_label != null ? 0.88 : 0.0;
        fields.wfh_hours = this.extractNumber(text, /(?:Total\s*WFH\s*Hours|WFH\s*Hours|Hours\s*Worked\s*From\s*Home|Total\s*Hours)\s*[:\-]?\s*([\d,]+(?:\.\d+)?)/i);
        conf.wfh_hours = fields.wfh_hours != null ? 0.92 : 0.0;
        fields.has_supporting_bill = true;
      } else if (docType === "trust_distribution") {
        fields.fund_or_trust_name = this.extractLine(text, /(?:Fund|Trust|Issuer|Managed\s*Fund|ETF|Name)\s*[:\-]\s*([^\r\n]+)/i);
        conf.fund_or_trust_name = fields.fund_or_trust_name != null ? 0.90 : 0.0;
        fields.trust_type = /family|discretionary/i.test(text || "") ? "family_discretionary_trust" : (/unit\s*trust/i.test(text || "") ? "unit_trust" : "managed_fund_etf");
        fields.non_primary_production_income = this.extractNumber(text, /(?:13U|Non[-\s]*Primary\s*Production(?:\s*Income)?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        fields.franked_distributions = this.extractNumber(text, /(?:13C|Franked\s*Distributions?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        fields.franking_credits = this.extractNumber(text, /(?:13Q|Franking\s*Credits?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        fields.discount_capital_gains = this.extractNumber(text, /(?:18A|Net\s*Capital\s*Gain|Capital\s*Gains?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        fields.foreign_income = this.extractNumber(text, /(?:20E|20M|Foreign\s*(?:Source\s*)?Income)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        fields.foreign_income_tax_offset = this.extractNumber(text, /(?:20O|FITO|Foreign\s*Income\s*Tax\s*Offset)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        fields.tfn_withholding_credits = this.extractNumber(text, /(?:13R|TFN\s*(?:Amounts?\s*)?Withheld)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        fields.amit_cost_base_net_amount = this.extractNumber(text, /(?:AMIT\s*Cost\s*Base(?:\s*Net)?(?:\s*Adjustment|\s*Amount)?)\s*[:\-]?\s*-?\$?\s*([\d,]+\.\d{2})/i);
      } else if (docType === "cgt_disposal") {
        fields.asset_name = this.extractLine(text, /(?:Asset|Security|Ticker|Shares?|Crypto|Property)\s*[:\-]\s*([^\r\n]+)/i);
        conf.asset_name = fields.asset_name != null ? 0.88 : 0.0;
        fields.asset_type = /btc|eth|crypto|coin|usdt|sol/i.test(text || "") ? "crypto" : (/property|house|unit|land/i.test(text || "") ? "property" : "shares_etf");
        const acqLine = this.extractLine(text, /(?:Acquisition|Purchase|Bought)\s*Date\s*[:\-]\s*([^\r\n]+)/i);
        fields.acquisition_date = acqLine ? this.findFirstDate(acqLine) : null;
        const dispLine = this.extractLine(text, /(?:Disposal|Sale|Contract|Sold)\s*Date\s*[:\-]\s*([^\r\n]+)/i)
          || this.extractLine(text, /(?:^|\r?\n)\s*Date\s*[:\-]\s*([^\r\n]+)/i);
        if (dispLine) {
          const d = this.findFirstDate(dispLine);
          if (d) { fields.date = d; conf.date = 0.94; }
        }
        fields.proceeds_aud = this.extractNumber(text, /(?:Proceeds|Sale\s*(?:Value|Price|Amount)|Disposal\s*Value)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        conf.proceeds_aud = fields.proceeds_aud != null ? 0.90 : 0.0;
        fields.cost_base_aud = this.extractNumber(text, /(?:Cost\s*Base|Purchase\s*(?:Cost|Price|Amount))\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        conf.cost_base_aud = fields.cost_base_aud != null ? 0.90 : 0.0;
        fields.incidental_costs_aud = this.extractNumber(text, /(?:Brokerage|Incidental\s*Costs?|Selling\s*Costs?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.prior_year_capital_loss_aud = 0;
        fields.australian_resident_for_cgt = true;
        fields.main_residence_exempt = false;
      } else if (docType === "rental_property") {
        fields.property_address = this.extractLine(text, /(?:Property(?:\s*Address)?|Address)\s*[:\-]\s*([^\r\n]+)/i);
        conf.property_address = fields.property_address != null ? 0.88 : 0.0;
        fields.ownership_percent = this.extractNumber(text, /(?:Ownership|Share)\s*[:\-]?\s*(\d{1,3}(?:\.\d+)?)\s*%/i) || 100;
        fields.weeks_rented = this.extractNumber(text, /(?:Weeks\s*Rented)\s*[:\-]?\s*(\d{1,2})/i);
        fields.gross_rent_aud = this.extractNumber(text, /(?:Gross\s*Rent(?:al\s*Income)?|Total\s*Rent)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        conf.gross_rent_aud = fields.gross_rent_aud != null ? 0.92 : 0.0;
        fields.interest_on_loan_aud = this.extractNumber(text, /(?:Loan\s*Interest|Interest\s*(?:on\s*Loan)?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.property_mgmt_fees_aud = this.extractNumber(text, /(?:Management\s*Fees?|Agent\s*Fees?|Commission)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.council_water_rates_aud = this.extractNumber(text, /(?:Council|Water)\s*Rates?\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.insurance_strata_aud = this.extractNumber(text, /(?:Insurance|Strata|Body\s*Corporate)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.repairs_maintenance_aud = this.extractNumber(text, /(?:Repairs?(?:\s*&\s*Maintenance)?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.capital_works_div43_aud = this.extractNumber(text, /(?:Capital\s*Works|Div(?:ision)?\s*43)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.depreciation_div40_aud = this.extractNumber(text, /(?:Depreciation|Div(?:ision)?\s*40)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.other_rental_expenses_aud = 0;
      } else if (docType === "foreign_income") {
        fields.source_country = this.extractLine(text, /(?:Country|Source\s*Country|Jurisdiction)\s*[:\-]\s*([^\r\n]+)/i);
        conf.source_country = fields.source_country != null ? 0.88 : 0.0;
        fields.payer_name = this.extractLine(text, /(?:Payer|Broker|Employer|Company|From)\s*[:\-]\s*([^\r\n]+)/i);
        fields.income_type = /dividend/i.test(text || "") ? "foreign_dividends" : (/salary|wages|employment/i.test(text || "") ? "foreign_employment" : (/interest/i.test(text || "") ? "foreign_interest" : "other"));
        const mCurF = (text || "").match(/\b(USD|EUR|GBP|NZD|SGD|CAD|JPY|HKD|AUD)\b/);
        fields.currency = mCurF ? mCurF[1] : "USD";
        fields.exchange_rate = fields.currency === "AUD" ? 1.0 : null;
        fields.gross_foreign_amount = this.extractNumber(text, /(?:Gross\s*(?:Foreign\s*)?(?:Income|Amount|Dividend)|Total\s*Gross)\s*[:\-]?\s*(?:USD|EUR|GBP|AUD|\$)?\s*([\d,]+\.\d{2})/i);
        conf.gross_foreign_amount = fields.gross_foreign_amount != null ? 0.90 : 0.0;
        fields.foreign_tax_paid_amount = this.extractNumber(text, /(?:Foreign\s*Tax(?:\s*Withheld|\s*Paid)?|Withholding\s*Tax)\s*[:\-]?\s*(?:USD|EUR|GBP|AUD|\$)?\s*([\d,]+\.\d{2})/i) || 0;
      } else if (docType === "sole_trader") {
        fields.business_name = this.extractLine(text, /(?:Business(?:\s*Name)?|Trading\s*Name|Platform|Client)\s*[:\-]\s*([^\r\n]+)/i);
        conf.business_name = fields.business_name != null ? 0.88 : 0.0;
        fields.business_type = /uber|didi|ola|doordash|menulog|deliveroo|rideshare|gig/i.test(text || "") ? "gig_economy_uber_delivery" : "freelance_consulting";
        fields.gross_business_income_aud = this.extractNumber(text, /(?:Gross\s*(?:Business\s*)?(?:Income|Earnings|Revenue|Fares)|Total\s*Income)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        conf.gross_business_income_aud = fields.gross_business_income_aud != null ? 0.90 : 0.0;
        fields.cost_of_sales_aud = this.extractNumber(text, /(?:Cost\s*of\s*Sales)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.business_expenses_aud = this.extractNumber(text, /(?:Business\s*Expenses?|Operating\s*Expenses?|Service\s*Fees?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.motor_vehicle_business_aud = this.extractNumber(text, /(?:Motor\s*Vehicle|Fuel|Car\s*Expenses?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.home_office_business_aud = this.extractNumber(text, /(?:Home\s*Office)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.gst_registered = /GST\s*Registered\s*[:\-]?\s*Yes/i.test(text || "");
        fields.psi_applies = false;
      } else if (docType === "bank_dividends") {
        fields.institution_or_company = this.extractLine(text, /(?:Bank|Institution|Company|Issuer|Registry)\s*[:\-]\s*([^\r\n]+)/i);
        conf.institution_or_company = fields.institution_or_company != null ? 0.88 : 0.0;
        fields.statement_type = /dividend|franking|asx|computershare|link\s*market/i.test(text || "") ? "share_dividends" : "bank_interest";
        fields.ownership_percent = this.extractNumber(text, /(?:Ownership|Share)\s*[:\-]?\s*(\d{1,3}(?:\.\d+)?)\s*%/i) || 100;
        fields.gross_interest_aud = this.extractNumber(text, /(?:Gross\s*Interest|Total\s*Interest|Interest\s*Paid)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.unfranked_dividends_aud = this.extractNumber(text, /(?:11S|Unfranked(?:\s*Dividends?)?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.franked_dividends_aud = this.extractNumber(text, /(?:11T|Franked(?:\s*Dividends?)?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.franking_credits_aud = this.extractNumber(text, /(?:11U|Franking\s*Credits?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
        fields.tfn_withholding_aud = this.extractNumber(text, /(?:TFN\s*(?:Amounts?\s*)?Withheld)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
      } else if (docType === "ess_statement") {
        fields.employer_name = this.extractLine(text, /(?:Employer|Company|Issuer)\s*[:\-]\s*([^\r\n]+)/i);
        conf.employer_name = fields.employer_name != null ? 0.88 : 0.0;
        fields.scheme_type = /upfront/i.test(text || "") ? "taxed_upfront_eligible" : "tax_deferred";
        fields.discount_amount_aud = this.extractNumber(text, /(?:Discount(?:\s*Amount)?|Assessable\s*Discount|ESS\s*Income)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        conf.discount_amount_aud = fields.discount_amount_aud != null ? 0.90 : 0.0;
        fields.tfn_withholding_aud = this.extractNumber(text, /(?:12C|TFN\s*(?:Amounts?\s*)?Withheld)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i) || 0;
      } else {
        fields.supplier_name = this.extractLine(text, /(?:Supplier|Merchant|Organisation|Vendor|From|Company)\s*[:\-]\s*([^\r\n]+)/i);
        if (fields.supplier_name == null && hasText) {
          const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          if (lines.length > 0 && lines[0].length <= 60) { fields.supplier_name = lines[0]; conf.supplier_name = 0.65; }
          else conf.supplier_name = 0.0;
        } else {
          conf.supplier_name = fields.supplier_name != null ? 0.92 : 0.0;
        }
        fields.description = this.extractLine(text, /(?:Description|Item|Service|Details)\s*[:\-]\s*([^\r\n]+)/i);
        conf.description = fields.description != null ? 0.88 : 0.0;
        fields.total_amount = this.extractNumber(text, /(?:Total\s*(?:Amount|Due|Paid|AUD)?|Amount\s*Paid|Donation\s*Amount)\s*[:\-]?\s*(?:AUD|USD|EUR|GBP|\$)?\s*([\d,]+\.\d{2})/i);
        conf.total_amount = fields.total_amount != null ? 0.94 : 0.0;
        fields.gst_amount = this.extractNumber(text, /(?:GST\s*(?:Included|Amount)?)\s*[:\-]?\s*\$?\s*([\d,]+\.\d{2})/i);
        conf.gst_amount = fields.gst_amount != null ? 0.92 : 0.0;

        if (/\b(GST[-\s]*Free|No\s*GST|Exempt)\b/i.test(text || "")) fields.gst_treatment = "gst_free";
        else if (/\b(Mixed\s*GST|Partial\s*GST)\b/i.test(text || "")) fields.gst_treatment = "mixed_gst";
        else fields.gst_treatment = "standard_gst";

        const mCur = (text || "").match(/\b(AUD|USD|EUR|GBP|NZD|SGD)\b/);
        fields.currency = mCur ? mCur[1] : "AUD";
        fields.exchange_rate = fields.currency.toUpperCase() === "AUD" ? 1.0 : null;
        const wp = this.extractNumber(text, /(?:Work\s*Use|Business\s*Use)\s*[:\-]?\s*(\d{1,3})\s*%/i);
        fields.work_use_percent = wp != null ? wp : 100.0;

        const isAsset = /\b(laptop|monitor|macbook|desk|chair|iphone|ipad|computer|equipment|printer|camera)\b/i.test(text || "");
        fields.is_asset = isAsset;
        fields.part_of_set_over_300 = false;
        fields.substantially_identical_over_300 = false;
        fields.depreciation_method = "diminishing_value";
        fields.asset_effective_life_years = isAsset ? this.guessAtoEffectiveLife(text) : null;
        fields.is_dgr = /\b(DGR|Deductible\s*Gift\s*Recipient)\b/i.test(text || "");
      }

      return {
        fields,
        confidence: conf,
        method: hasText ? "local_zero_token" : "image_needs_extract",
        notes: hasText
          ? "Extracted locally in your browser with 0 AI tokens (supports plain text & FlateDecode PDFs). Missing fields are left null."
          : "Scanned image or image-only PDF without a text layer. Use Gemini Flash 1-shot or enter fields manually."
      };
    }

    determineAustralianFy(isoDate, fallbackFy) {
      const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m) {
        const y = Number(m[1]), mo = Number(m[2]);
        const sy = mo >= 7 ? y : y - 1;
        return `FY${sy}-${String((sy + 1) % 100).padStart(2, "0")}`;
      }
      return fallbackFy || "FY2025-26";
    }

    getFyBoundsUtc(fy) {
      const m = String(fy || "").match(/FY(\d{4})/);
      const y = m ? Number(m[1]) : 2025;
      return {
        startYear: y,
        startMs: Date.UTC(y, 6, 1),
        endMs: Date.UTC(y + 1, 5, 30)
      };
    }

    getAmountSlug(docType, fields) {
      const fmt = (v) => (v == null ? "TBD" : String(round2(v)));
      if (docType === "payslip") return fmt(getNullableNum(fields, "gross_pay"));
      if (docType === "car_d1") {
        if ((fields.method || "cents_per_km") === "logbook") return fmt(getNullableNum(fields, "logbook_total_running_costs"));
        return fmt(getNullableNum(fields, "kilometres")) + "km";
      }
      if (docType === "wfh_d5") return fmt(getNullableNum(fields, "wfh_hours")) + "h";
      if (docType === "trust_distribution") {
        const sum = getNum(fields, "non_primary_production_income", 0) + getNum(fields, "franked_distributions", 0);
        return fmt(sum > 0 ? sum : null);
      }
      if (docType === "cgt_disposal") return fmt(getNullableNum(fields, "proceeds_aud"));
      if (docType === "rental_property") return fmt(getNullableNum(fields, "gross_rent_aud"));
      if (docType === "foreign_income") return fmt(getNullableNum(fields, "gross_foreign_amount"));
      if (docType === "sole_trader") return fmt(getNullableNum(fields, "gross_business_income_aud"));
      if (docType === "bank_dividends") {
        const s = getNum(fields, "gross_interest_aud", 0) + getNum(fields, "unfranked_dividends_aud", 0) + getNum(fields, "franked_dividends_aud", 0);
        return fmt(s > 0 ? s : null);
      }
      if (docType === "ess_statement") return fmt(getNullableNum(fields, "discount_amount_aud"));
      return fmt(getNullableNum(fields, "total_amount"));
    }

    validateAustralianAbn(abn) {
      const digits = String(abn || "").replace(/\D/g, "");
      if (digits.length !== 11) return false;
      const weights = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
      let sum = 0;
      for (let i = 0; i < 11; i++) {
        let d = digits.charCodeAt(i) - 48;
        if (i === 0) d -= 1;
        sum += d * weights[i];
      }
      return sum % 89 === 0;
    }

    // ================= INGESTION & DETERMINISTIC ATO ENGINE =================

    async ingestFile(profile, originalFileName, contentBase64, docType, atoCategory, activeFy, forceUpload) {
      const slug = await this.ensureProfile(profile);
      const fileBytes = base64ToBytes(contentBase64);
      if (!fileBytes || fileBytes.length === 0) throw new Error("Empty file.");

      const ext = getExt(originalFileName);
      const allowed = [".jpg", ".jpeg", ".png", ".bmp", ".webp", ".pdf", ".txt", ".csv"];
      if (!allowed.includes(ext)) throw new Error(`Unsupported file format: ${ext}. Accepted: JPG, PNG, PDF, TXT, CSV.`);

      const sha256 = await sha256Hex(fileBytes);
      const idx = await this.getIndex(slug);
      idx.hashes = idx.hashes || {};
      if (idx.hashes[sha256]) {
        await this.logAudit(slug, "DUPLICATE_BLOCKED", originalFileName, `Blocked duplicate file SHA-256: ${sha256.slice(0, 12)}`, false);
        return {
          status: "duplicate",
          message: "This file already exists in your browser storage (matching SHA-256 hash). Automatically blocked (0 tokens).",
          existing_record_id: idx.hashes[sha256]
        };
      }

      const quality = await this.checkImageQuality(fileBytes, ext);
      if (!quality.quality_ok && !forceUpload) {
        await this.logAudit(slug, "QUALITY_REJECTED", originalFileName, "Image failed quality check; retake requested.", false);
        return {
          status: "quality_rejected",
          message: "Image quality check failed. Please retake a clearer photo or choose 'Force Upload & Flag'.",
          quality
        };
      }

      if (docType === "passport" || atoCategory === "CONFIDENTIAL") {
        const aesKey = this.getActiveVaultKey(slug);
        const encFileName = `${todayIso()}__CONFIDENTIAL__${safeSlug(getBaseNameNoExt(originalFileName), "passport")}${ext}.enc`;
        await idbPut("vault", `${slug}::file::${encFileName}`, await aesGcmEncrypt(fileBytes, aesKey));

        const rawText = await this.extractLocalText(fileBytes, ext);
        const extractedPassport = this.parsePassportText(rawText);
        if (Object.keys(extractedPassport).length > 0) {
          await idbPut("vault", `${slug}::cat::passport`, await aesGcmEncrypt(encUtf8.encode(JSON.stringify(extractedPassport)), aesKey));
          await this.updateConfidentialIndex(slug, "passport", extractedPassport);
        }

        idx.hashes[sha256] = "BROWSER_VAULT:" + encFileName;
        await this.saveIndex(slug, idx);
        await this.logAudit(slug, "CONFIDENTIAL_FILE_STORED", encFileName, "Encrypted (AES-256-GCM) into isolated Browser Vault (0 tokens).", true);
        return {
          status: "confidential_stored",
          message: "Encrypted (AES-256-GCM) and stored in isolated Browser Vault.",
          encrypted_file: encFileName,
          extracted_fields: extractedPassport,
          masked_preview: this.maskDict(extractedPassport)
        };
      }

      const recordId = `rec_${utcStamp().replace("_", "")}_${sha256.slice(0, 6)}`;
      const localText = await this.extractLocalText(fileBytes, ext);
      const sens = this.detectAndMaskSensitive(localText);
      const maskedText = sens.masked_text;
      const sensitiveDetected = sens.detected;

      let originalEncryptedExternally = false;
      let externalVaultFileName = null;
      let bytesToSave = fileBytes;
      let storedExt = ext;

      if (sensitiveDetected) {
        if (!this.isVaultUnlocked(slug)) {
          await this.logAudit(slug, "SENSITIVE_UPLOAD_BLOCKED", originalFileName, "Blocked storing unredacted file containing TFN/BSB/Passport while Encrypted Vault is locked.", true);
          return {
            status: "vault_required",
            message: "Sensitive data (TFN / BSB / Bank Account / Passport) detected in this file! Unlock the Encrypted Vault (Tab 4) first so the raw original can be encrypted separately and ONLY a redacted copy is stored in records."
          };
        }
        const aesKey = this.getActiveVaultKey(slug);
        externalVaultFileName = `${recordId}__RAW_ORIGINAL${ext}.enc`;
        await idbPut("vault", `${slug}::raw::${externalVaultFileName}`, await aesGcmEncrypt(fileBytes, aesKey));
        originalEncryptedExternally = true;
        bytesToSave = encUtf8.encode(`[REDACTED COPY — Unredacted original encrypted in Browser Vault: ${externalVaultFileName}]\r\n\r\n${maskedText}`);
        storedExt = ".txt";
      }

      const extraction = this.localExtractFields(docType, atoCategory, maskedText, originalFileName);
      const fields = extraction.fields;
      const docDate = fields.date || "";
      const fy = this.determineAustralianFy(docDate, activeFy);
      await this.ensureFy(slug, fy);

      const partySlug = safeSlug(fields.supplier_name || fields.employer_name || fields.fund_or_trust_name || fields.asset_name || fields.property_address || fields.source_country || fields.business_name || fields.institution_or_company || getBaseNameNoExt(originalFileName), "doc");
      const amtSlug = this.getAmountSlug(docType, fields);
      const dateSlug = docDate || todayIso();
      const redTag = sensitiveDetected ? "__REDACTED" : "";
      const stdFileName = `${dateSlug}__${atoCategory}__${partySlug}__${amtSlug}${redTag}__pending${storedExt}`;
      const relPath = `${fy}/pending_review/${stdFileName}`;

      await idbPut("files", `${slug}::${relPath}`, { bytes: bytesToSave, mime: getMimeType(storedExt), filename: stdFileName });

      const record = {
        id: recordId,
        profile: slug,
        financial_year: fy,
        selected_fy: activeFy,
        doc_type: docType,
        ato_category: atoCategory,
        status: "pending",
        tier: "pending_review",
        original_filename: originalFileName,
        stored_filename: stdFileName,
        stored_rel_path: relPath,
        sha256,
        file_ext: storedExt,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        extraction_method: extraction.method,
        tokens_used: 0,
        extraction_notes: extraction.notes,
        sensitive_redacted: sensitiveDetected,
        raw_original_vault_file: externalVaultFileName,
        raw_original_encrypted_externally: originalEncryptedExternally,
        raw_text_preview: maskedText.slice(0, 4000),
        quality,
        quality_forced: !quality.quality_ok && !!forceUpload,
        fields,
        confidence: extraction.confidence,
        flag_resolutions: {}
      };

      await this.evaluateAndPersistRecord(slug, record);
      idx.hashes[sha256] = recordId;
      await this.saveIndex(slug, idx);

      await this.logAudit(
        slug, "UPLOAD", recordId,
        `Uploaded '${originalFileName}' -> ${stdFileName}${originalEncryptedExternally ? " (RAW ORIGINAL encrypted in Vault!)" : ""}, 0 tokens.`,
        sensitiveDetected
      );
      return { status: "ok", record };
    }

    addFlag(flags, resolutions, code, severity, message) {
      const r = (resolutions && resolutions[code]) || {};
      flags.push({
        code,
        severity,
        message,
        resolved: !!r.resolved,
        resolution_reason: r.reason || ""
      });
    }

    async checkLogicalDuplicate(profile, fy, currentId, docType, fields) {
      const date = fields.date || "";
      if (!date) return false;
      const amt = docType === "payslip" ? getNullableNum(fields, "gross_pay") : getNullableNum(fields, "total_amount");
      if (amt === null) return false;
      const party = String(fields.supplier_name || fields.employer_name || "").trim().toLowerCase();
      const recs = await this.listRecords(profile, fy);
      for (const r of recs) {
        if (r.id === currentId || r.status === "discarded") continue;
        const rf = r.fields || {};
        if ((rf.date || "") !== date) continue;
        const oAmt = r.doc_type === "payslip" ? getNullableNum(rf, "gross_pay") : getNullableNum(rf, "total_amount");
        if (oAmt === null || Math.abs(oAmt - amt) > 0.01) continue;
        const oParty = String(rf.supplier_name || rf.employer_name || "").trim().toLowerCase();
        if (!party || party === oParty) return true;
      }
      return false;
    }

    getApprovedSubfolder(cat) {
      switch (String(cat || "").toUpperCase()) {
        case "INCOME": return "income_payslips";
        case "BANK_DIVIDENDS": return "bank_interest_dividends";
        case "ESS": return "employee_share_schemes";
        case "SOLE_TRADER": return "sole_trader_abn";
        case "TRUST_FUND": return "trusts_managed_funds";
        case "CGT": return "cgt_disposals";
        case "RENTAL": return "rental_properties";
        case "FOREIGN_INCOME": return "foreign_income";
        case "D1": return "D1_car";
        case "D2": return "D2_travel";
        case "D3": return "D3_clothing";
        case "D4": return "D4_education";
        case "D6": return "D6_low_value_pool";
        case "D7": return "D7_interest_ded";
        case "D8": return "D8_dividend_ded";
        case "D9": return "D9_donations";
        case "D10": return "D10_tax_affairs";
        case "D12": return "D12_super";
        case "D15": return "D15_other_ded";
        default: return "D5_other_wfh";
      }
    }

    async moveStoredFileIfNeeded(profile, fy, record, targetTier, atoCat) {
      const slug = safeSlug(profile, "personal");
      const oldRel = record.stored_rel_path;
      if (!oldRel) return;
      const fileObj = await idbGet("files", `${slug}::${oldRel}`);
      if (!fileObj) return;

      const ext = record.file_ext || getExt(record.stored_filename);
      const fields = record.fields || {};
      const dateSlug = fields.date || todayIso();
      const partySlug = safeSlug(fields.supplier_name || fields.employer_name || fields.fund_or_trust_name || fields.asset_name || fields.property_address || fields.source_country || fields.business_name || fields.institution_or_company || "doc", "doc");
      const amtSlug = this.getAmountSlug(record.doc_type, fields);
      const redTag = record.sensitive_redacted ? "__REDACTED" : "";
      const statusTag = targetTier === "approved" ? "approved" : (targetTier === "needs_verification" ? "verify" : "pending");
      const newName = `${dateSlug}__${atoCat}__${partySlug}__${amtSlug}${redTag}__${statusTag}${ext}`;
      const newRel = targetTier === "approved"
        ? `${fy}/approved/${this.getApprovedSubfolder(atoCat)}/${newName}`
        : `${fy}/${targetTier}/${newName}`;

      if (newRel !== oldRel) {
        await idbPut("files", `${slug}::${newRel}`, { bytes: fileObj.bytes, mime: fileObj.mime, filename: newName });
        await idbDelete("files", `${slug}::${oldRel}`);
        record.stored_filename = newName;
        record.stored_rel_path = newRel;
      }
    }

    async evaluateAndPersistRecord(profile, record) {
      const slug = safeSlug(profile, "personal");
      const docType = record.doc_type || "receipt_expense";
      const atoCat = record.ato_category || "D5";
      const fields = record.fields || {};
      const oldFy = record.financial_year || "FY2025-26";
      const docDate = fields.date || "";
      const fy = this.determineAustralianFy(docDate, oldFy);
      record.financial_year = fy;
      await this.ensureFy(slug, fy);

      const rule = await this.getRule(fy);
      const rulesVerified = !!(rule && String(rule.status || "").toLowerCase() === "verified");
      const flags = [];
      const resolutions = record.flag_resolutions || {};

      if (record.quality_forced) {
        this.addFlag(flags, resolutions, "LOW_IMAGE_QUALITY", "warning", "Image failed initial quality check. Verify every figure carefully against the original document.");
      }

      const templates = await this.getAllTemplates();
      const tpl = templates[docType];
      if (tpl && Array.isArray(tpl.required_fields)) {
        const missing = [];
        for (const key of tpl.required_fields) {
          if (docType === "car_d1" && (fields.method || "cents_per_km") === "logbook" && key === "kilometres") continue;
          if (fields[key] === undefined || fields[key] === null || String(fields[key]).trim() === "") missing.push(key);
        }
        if (docType === "car_d1" && (fields.method || "cents_per_km") === "logbook") {
          if (getNullableNum(fields, "logbook_business_use_percent") === null) missing.push("logbook_business_use_percent");
          if (getNullableNum(fields, "logbook_total_running_costs") === null) missing.push("logbook_total_running_costs");
        }
        if (missing.length > 0) {
          this.addFlag(flags, resolutions, "MISSING_REQUIRED_FIELD", "error", `Missing required fields: ${missing.join(", ")}. AI will not guess — please fill from the original.`);
        }
      }

      const selectedFy = record.selected_fy || fy;
      if (docDate && fy.toLowerCase() !== selectedFy.toLowerCase()) {
        this.addFlag(flags, resolutions, "DATE_OUTSIDE_SELECTED_FY", "warning", `Document date (${docDate}) falls in ${fy}, outside the selected year (${selectedFy}). Routed automatically to ${fy}.`);
      }

      if (fields.abn && !this.validateAustralianAbn(fields.abn)) {
        this.addFlag(flags, resolutions, "INVALID_ABN", "error", `ABN '${fields.abn}' failed the official 11-digit ATO checksum validation.`);
      }

      const gstTreatment = fields.gst_treatment || "standard_gst";
      const totalAmt = getNullableNum(fields, "total_amount");
      const gstAmt = getNullableNum(fields, "gst_amount");
      if (gstTreatment === "standard_gst" && totalAmt !== null && gstAmt !== null && gstAmt > 0) {
        const expectedGst = round2(totalAmt / 11.0);
        if (Math.abs(gstAmt - expectedGst) > 0.05) {
          this.addFlag(flags, resolutions, "GST_MISMATCH", "warning", `GST ($${gstAmt.toFixed(2)}) differs from 1/11 of total ($${expectedGst.toFixed(2)}). If this receipt has GST-free items, switch 'GST Treatment' to Mixed GST or GST-Free.`);
        }
      }

      if (docType === "payslip") {
        const gross = getNullableNum(fields, "gross_pay");
        const tax = getNullableNum(fields, "tax_withheld");
        const net = getNullableNum(fields, "net_pay");
        if (gross !== null && tax !== null && net !== null) {
          const expectedNet = round2(gross - tax);
          if (Math.abs(net - expectedNet) > 0.05) {
            this.addFlag(flags, resolutions, "PAYSLIP_MATH_MISMATCH", "error", `Gross ($${gross.toFixed(2)}) - Tax ($${tax.toFixed(2)}) = $${expectedNet.toFixed(2)}, differing from Net ($${net.toFixed(2)}). Check salary sacrifice or post-tax deductions.`);
          }
        }
      }

      if (await this.checkLogicalDuplicate(slug, fy, record.id, docType, fields)) {
        this.addFlag(flags, resolutions, "POSSIBLE_DUPLICATE", "warning", `Another record in ${fy} has the same date, supplier, and amount.`);
      }

      const currency = String(fields.currency || "AUD").toUpperCase();
      const fx = getNullableNum(fields, "exchange_rate");
      if ((docType === "receipt_expense" || docType === "foreign_income") && currency !== "AUD" && (fx === null || fx <= 0)) {
        this.addFlag(flags, resolutions, "MISSING_EXCHANGE_RATE", "error", `Foreign currency document (${currency}) is missing an ATO exchange rate to AUD.`);
      }

      const calc = {};
      if (!rulesVerified) {
        this.addFlag(flags, resolutions, "UNVERIFIED_FY_RULES", "error", `ATO rules file for ${fy} is UNVERIFIED. Complete the ATO verification checklist in 'ATO Rules, Backups & Audit' before calculations run.`);
        calc.calculated_aud = null;
        calc.formula = `Calculation paused (${fy} ATO rules not yet verified).`;
        calc.status = "blocked_unverified_rules";
      } else {
        this.computeAtoCalculation(fy, docType, atoCat, fields, rule.rates || {}, flags, resolutions, calc);
      }

      record.flags = flags;
      record.calculation = calc;
      record.updated_at = new Date().toISOString();
      record.unresolved_flag_count = flags.filter((f) => !f.resolved).length;

      if (record.status !== "approved" && record.status !== "discarded") {
        const targetTier = record.unresolved_flag_count > 0 ? "needs_verification" : "pending_review";
        record.tier = targetTier;
        await this.moveStoredFileIfNeeded(slug, fy, record, targetTier, atoCat);
      }

      if (oldFy !== fy) {
        await idbDelete("records", `${slug}::${oldFy}::${record.id}`);
      }
      await idbPut("records", `${slug}::${fy}::${record.id}`, record);
    }

    computeAtoCalculation(fy, docType, atoCat, fields, rates, flags, resolutions, calc) {
      const kmRate = getNum(rates, "cents_per_km_rate", 0.88);
      const kmMax = getNum(rates, "cents_per_km_max_km", 5000);
      const wfhRate = getNum(rates, "wfh_fixed_rate_per_hour", 0.70);
      const assetThreshold = getNum(rates, "instant_asset_deduction_threshold_aud", 300.0);

      if (docType === "payslip" || atoCat === "INCOME") {
        const gross = getNullableNum(fields, "gross_pay");
        const tax = getNullableNum(fields, "tax_withheld");
        const sup = getNullableNum(fields, "superannuation");
        if (gross === null) { calc.calculated_aud = null; calc.formula = "Missing Gross Pay."; return; }
        calc.calculated_aud = round2(gross);
        calc.tax_withheld_aud = tax !== null ? round2(tax) : 0.0;
        calc.super_aud = sup !== null ? round2(sup) : 0.0;
        calc.formula = `Gross Pay = $${gross.toFixed(2)} | PAYG Tax Withheld = $${(tax || 0).toFixed(2)} | Super = $${(sup || 0).toFixed(2)}`;
        calc.status = "calculated";
        return;
      }

      // Managed Funds / ETFs / Family & Unit Trusts (Item 13 / AMMA)
      if (docType === "trust_distribution" || atoCat === "TRUST_FUND") {
        const npp = getNum(fields, "non_primary_production_income", 0);
        const franked = getNum(fields, "franked_distributions", 0);
        const fc = getNum(fields, "franking_credits", 0);
        const cg = getNum(fields, "discount_capital_gains", 0);
        const foreignInc = getNum(fields, "foreign_income", 0);
        const fito = getNum(fields, "foreign_income_tax_offset", 0);
        const tfnW = getNum(fields, "tfn_withholding_credits", 0);
        const amit = getNum(fields, "amit_cost_base_net_amount", 0);
        const totalAssessable = round2(npp + franked + fc + cg + foreignInc);

        if (fields.trust_type === "family_discretionary_trust") {
          this.addFlag(flags, resolutions, "FAMILY_TRUST_RESOLUTION_CHECK", "warning", "Family / Discretionary Trust: Confirm the Trustee Distribution Resolution was signed on or before 30 June and reconcile against the Trust Tax Return.");
        }
        if (amit !== 0) {
          this.addFlag(flags, resolutions, "AMIT_COST_BASE_NOTE", "warning", `AMIT Cost Base Net Adjustment ($${amit.toFixed(2)} AUD): Record this adjustment on your ETF/fund cost base register for future CGT calculations.`);
        }
        if (fito > getNum(rates, "fito_no_calc_limit_aud", 1000.0)) {
          this.addFlag(flags, resolutions, "FITO_OVER_1000_LIMIT", "warning", `Foreign Income Tax Offset ($${fito.toFixed(2)} AUD) exceeds $1,000 — ATO requires calculating your FITO limit.`);
        }

        calc.calculated_aud = totalAssessable;
        calc.franking_credits_aud = round2(fc);
        calc.fito_aud = round2(fito);
        calc.tfn_withholding_aud = round2(tfnW);
        calc.formula = `Assessable Trust/Fund Distribution = $${totalAssessable.toFixed(2)} AUD (13U $${npp.toFixed(2)} + 13C $${franked.toFixed(2)} + 13Q Franking Credits $${fc.toFixed(2)} + 18A CGT $${cg.toFixed(2)} + 20E Foreign $${foreignInc.toFixed(2)}) | Credits: Franking $${fc.toFixed(2)}, FITO $${fito.toFixed(2)}, TFN Withheld $${tfnW.toFixed(2)}`;
        calc.status = "calculated";
        return;
      }

      // Capital Gains Tax — Shares, ETFs, Crypto, Property (Item 18)
      if (docType === "cgt_disposal" || atoCat === "CGT") {
        const proceeds = getNullableNum(fields, "proceeds_aud");
        const costBase = getNullableNum(fields, "cost_base_aud");
        const incidental = getNum(fields, "incidental_costs_aud", 0);
        const priorLoss = Math.max(0, getNum(fields, "prior_year_capital_loss_aud", 0));
        if (proceeds === null || costBase === null) {
          calc.calculated_aud = null;
          calc.formula = "Missing Capital Proceeds or Cost Base (AUD).";
          return;
        }
        if (fields.main_residence_exempt) {
          this.addFlag(flags, resolutions, "CGT_MAIN_RESIDENCE_VERIFY", "warning", "Main Residence Exemption selected: confirm the property was your main residence for the entire ownership period (no rental/business use) and report exemption code in myTax.");
          calc.calculated_aud = 0;
          calc.capital_loss_aud = 0;
          calc.formula = `Main Residence Exemption applied -> Net Capital Gain = $0.00 AUD (Proceeds $${proceeds.toFixed(2)} vs Cost Base $${(costBase + incidental).toFixed(2)}).`;
          calc.status = "calculated";
          return;
        }

        const rawGain = round2(proceeds - costBase - incidental);
        if (rawGain < 0) {
          const loss = Math.abs(rawGain);
          calc.calculated_aud = 0;
          calc.capital_loss_aud = round2(loss);
          calc.formula = `Capital Loss = -$${loss.toFixed(2)} AUD (Proceeds $${proceeds.toFixed(2)} − Cost Base $${costBase.toFixed(2)} − Incidental $${incidental.toFixed(2)}). Capital losses cannot offset salary; carry forward to Item 18V.`;
          calc.status = "calculated";
          return;
        }

        let heldOver12m = false;
        let daysHeld = null;
        const mAcq = String(fields.acquisition_date || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const mDisp = String(fields.date || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (mAcq && mDisp) {
          const acqMs = Date.UTC(Number(mAcq[1]), Number(mAcq[2]) - 1, Number(mAcq[3]));
          const dispMs = Date.UTC(Number(mDisp[1]), Number(mDisp[2]) - 1, Number(mDisp[3]));
          daysHeld = Math.round((dispMs - acqMs) / 86400000);
          // ATO requires strictly more than 12 months between acquisition and disposal contract dates
          const anniversaryMs = Date.UTC(Number(mAcq[1]) + 1, Number(mAcq[2]) - 1, Number(mAcq[3]));
          heldOver12m = dispMs > anniversaryMs;
        } else {
          this.addFlag(flags, resolutions, "CGT_MISSING_ACQUISITION_DATE", "warning", "Acquisition date missing — 50% CGT discount NOT applied. Enter Acquisition Date if held > 12 months.");
        }

        const afterLoss = Math.max(0, round2(rawGain - priorLoss));
        const resident = fields.australian_resident_for_cgt !== false;
        const discountRate = getNum(rates, "cgt_discount_rate", 0.50);
        const discountApplies = resident && heldOver12m && afterLoss > 0;
        const netGain = discountApplies ? round2(afterLoss * (1.0 - discountRate)) : afterLoss;

        calc.calculated_aud = netGain;
        calc.total_current_year_gain_aud = rawGain;
        calc.capital_loss_aud = 0;
        calc.cgt_discount_applied = discountApplies;
        calc.formula = `Raw Gain $${rawGain.toFixed(2)} (Proceeds $${proceeds.toFixed(2)} − Cost $${(costBase + incidental).toFixed(2)})`
          + (priorLoss > 0 ? ` − Prior Loss $${priorLoss.toFixed(2)} = $${afterLoss.toFixed(2)}` : "")
          + (discountApplies ? ` × 50% Resident CGT Discount (held ${daysHeld} days > 12m) = $${netGain.toFixed(2)} AUD (Item 18A)` : ` (No 50% discount${daysHeld != null ? `, held ${daysHeld} days` : ""}) = $${netGain.toFixed(2)} AUD (Item 18A)`);
        calc.status = "calculated";
        return;
      }

      // Rental Properties (Item 21)
      if (docType === "rental_property" || atoCat === "RENTAL") {
        const grossRent = getNullableNum(fields, "gross_rent_aud");
        if (grossRent === null) { calc.calculated_aud = null; calc.formula = "Missing Gross Rental Income (AUD)."; return; }
        const ownPct = Math.min(100, Math.max(0, getNum(fields, "ownership_percent", 100)));
        const expLoan = getNum(fields, "interest_on_loan_aud", 0);
        const expMgmt = getNum(fields, "property_mgmt_fees_aud", 0);
        const expRates = getNum(fields, "council_water_rates_aud", 0);
        const expIns = getNum(fields, "insurance_strata_aud", 0);
        const expRepairs = getNum(fields, "repairs_maintenance_aud", 0);
        const expDiv43 = getNum(fields, "capital_works_div43_aud", 0);
        const expDiv40 = getNum(fields, "depreciation_div40_aud", 0);
        const expOther = getNum(fields, "other_rental_expenses_aud", 0);
        const totalExp = round2(expLoan + expMgmt + expRates + expIns + expRepairs + expDiv43 + expDiv40 + expOther);
        const netWhole = round2(grossRent - totalExp);
        const netShare = round2(netWhole * (ownPct / 100.0));

        if (expRepairs > 500) {
          this.addFlag(flags, resolutions, "RENTAL_REPAIRS_VS_CAPITAL", "warning", `Repairs & maintenance ($${expRepairs.toFixed(2)}): Verify these are genuine repairs (not initial repairs or capital improvements, which must be depreciated).`);
        }
        const wks = getNullableNum(fields, "weeks_rented");
        if (wks !== null && wks < 52) {
          this.addFlag(flags, resolutions, "RENTAL_PART_YEAR_APPORTION", "warning", `Property rented/available ${wks}/52 weeks: Ensure expenses are apportioned to exclude private use periods.`);
        }

        calc.calculated_aud = netShare;
        calc.gross_rent_share_aud = round2(grossRent * (ownPct / 100.0));
        calc.total_rental_expenses_share_aud = round2(totalExp * (ownPct / 100.0));
        calc.formula = `Net Rent (${ownPct}% share): (Gross $${grossRent.toFixed(2)} − Expenses $${totalExp.toFixed(2)}) × ${ownPct}% = ${netShare < 0 ? "-" : ""}$${Math.abs(netShare).toFixed(2)} AUD${netShare < 0 ? " (Net Rental Loss / Negative Gearing)" : ""}`;
        calc.status = "calculated";
        return;
      }

      // Foreign Source Income & FITO (Item 20)
      if (docType === "foreign_income" || atoCat === "FOREIGN_INCOME") {
        const grossF = getNullableNum(fields, "gross_foreign_amount");
        if (grossF === null) { calc.calculated_aud = null; calc.formula = "Missing Gross Foreign Income."; return; }
        const cur = String(fields.currency || "USD").toUpperCase();
        let fxRate = 1.0;
        if (cur !== "AUD") {
          const fxVal = getNullableNum(fields, "exchange_rate");
          if (fxVal === null || fxVal <= 0) { calc.calculated_aud = null; calc.formula = `Waiting for ATO exchange rate (${cur} -> AUD).`; return; }
          fxRate = fxVal;
        }
        const taxF = getNum(fields, "foreign_tax_paid_amount", 0);
        const grossAud = round2(grossF * fxRate);
        const fitoAud = round2(taxF * fxRate);
        if (fitoAud > getNum(rates, "fito_no_calc_limit_aud", 1000.0)) {
          this.addFlag(flags, resolutions, "FITO_OVER_1000_LIMIT", "warning", `Foreign Income Tax Offset ($${fitoAud.toFixed(2)} AUD) exceeds $1,000 — ATO requires calculating your FITO limit.`);
        }
        calc.calculated_aud = grossAud;
        calc.fito_aud = fitoAud;
        calc.formula = `Foreign Income: ${cur} ${grossF.toFixed(2)} × FX ${fxRate} = $${grossAud.toFixed(2)} AUD | Foreign Income Tax Offset (20O) = $${fitoAud.toFixed(2)} AUD`;
        calc.status = "calculated";
        return;
      }

      // Sole Trader / ABN Business & Gig Economy (Items 14-16)
      if (docType === "sole_trader" || atoCat === "SOLE_TRADER") {
        const grossB = getNullableNum(fields, "gross_business_income_aud");
        if (grossB === null) { calc.calculated_aud = null; calc.formula = "Missing Gross Business Income (AUD)."; return; }
        const totalExp = round2(
          getNum(fields, "cost_of_sales_aud", 0) + getNum(fields, "business_expenses_aud", 0)
          + getNum(fields, "motor_vehicle_business_aud", 0) + getNum(fields, "home_office_business_aud", 0)
        );
        const netBiz = round2(grossB - totalExp);
        const gstThresh = getNum(rates, "gst_registration_threshold_aud", 75000);
        if (fields.business_type === "gig_economy_uber_delivery" && !fields.gst_registered) {
          this.addFlag(flags, resolutions, "RIDESHARE_GST_MANDATORY", "warning", "Rideshare / Uber drivers must register for GST from $1 of turnover (food delivery follows the $75,000 GST threshold). Verify your GST status.");
        } else if (grossB >= gstThresh && !fields.gst_registered) {
          this.addFlag(flags, resolutions, "GST_REGISTRATION_THRESHOLD_75K", "warning", `Gross business turnover ($${grossB.toFixed(2)} AUD) reached the $${gstThresh.toFixed(0)} AUD mandatory ATO GST registration threshold.`);
        }
        if (fields.psi_applies) {
          this.addFlag(flags, resolutions, "PSI_RULES_WARNING", "warning", "Personal Services Income (PSI) rules apply: home occupancy expenses and certain deductions are restricted under ATO PSI rules.");
        }
        if (netBiz < 0) {
          this.addFlag(flags, resolutions, "NON_COMMERCIAL_LOSS_CHECK", "warning", `Net business loss (-$${Math.abs(netBiz).toFixed(2)} AUD): Confirm you pass ATO Non-Commercial Loss tests (e.g. $20k assessable income test + <$250k adjusted income) before offsetting against salary.`);
        }
        calc.calculated_aud = netBiz;
        calc.formula = `Net Business Income: Gross $${grossB.toFixed(2)} − Business Expenses $${totalExp.toFixed(2)} = ${netBiz < 0 ? "-" : ""}$${Math.abs(netBiz).toFixed(2)} AUD`;
        calc.status = "calculated";
        return;
      }

      // Australian Bank Interest (Item 10) & Share Dividends (Item 11)
      if (docType === "bank_dividends" || atoCat === "BANK_DIVIDENDS") {
        const ownPct = Math.min(100, Math.max(0, getNum(fields, "ownership_percent", 100)));
        const factor = ownPct / 100.0;
        const intAud = round2(getNum(fields, "gross_interest_aud", 0) * factor);
        const unfranked = round2(getNum(fields, "unfranked_dividends_aud", 0) * factor);
        const franked = round2(getNum(fields, "franked_dividends_aud", 0) * factor);
        const fc = round2(getNum(fields, "franking_credits_aud", 0) * factor);
        const tfnW = round2(getNum(fields, "tfn_withholding_aud", 0) * factor);
        const totalAssessable = round2(intAud + unfranked + franked + fc);
        calc.calculated_aud = totalAssessable;
        calc.franking_credits_aud = fc;
        calc.tfn_withholding_aud = tfnW;
        calc.formula = `Assessable Interest/Dividends (${ownPct}% share) = $${totalAssessable.toFixed(2)} AUD (Interest $${intAud.toFixed(2)} + Unfranked $${unfranked.toFixed(2)} + Franked $${franked.toFixed(2)} + Franking Credits $${fc.toFixed(2)}) | TFN Withheld $${tfnW.toFixed(2)}`;
        calc.status = "calculated";
        return;
      }

      // Employee Share Schemes — ESS (Item 12)
      if (docType === "ess_statement" || atoCat === "ESS") {
        const disc = getNullableNum(fields, "discount_amount_aud");
        if (disc === null) { calc.calculated_aud = null; calc.formula = "Missing Assessable ESS Discount Amount (AUD)."; return; }
        const tfnW = round2(getNum(fields, "tfn_withholding_aud", 0));
        calc.calculated_aud = round2(disc);
        calc.tfn_withholding_aud = tfnW;
        calc.formula = `ESS Assessable Discount (${fields.scheme_type || "tax_deferred"}) = $${disc.toFixed(2)} AUD | TFN Withheld (12C) = $${tfnW.toFixed(2)} AUD`;
        calc.status = "calculated";
        return;
      }

      if (docType === "car_d1" || atoCat === "D1") {
        const method = fields.method || "cents_per_km";
        const km = getNullableNum(fields, "kilometres");
        const lbPct = getNullableNum(fields, "logbook_business_use_percent");
        const lbCosts = getNullableNum(fields, "logbook_total_running_costs");
        const cpkClaim = km !== null ? round2(Math.min(km, kmMax) * kmRate) : null;
        const lbClaim = (lbPct !== null && lbCosts !== null) ? round2(lbCosts * (Math.min(100, Math.max(0, lbPct)) / 100.0)) : null;

        if (method === "logbook") {
          if (lbClaim === null) { calc.calculated_aud = null; calc.formula = "Logbook method requires Total Running Costs ($) and Logbook Business Use %."; return; }
          calc.calculated_aud = lbClaim;
          calc.d1_method = "logbook";
          const cmp = cpkClaim !== null ? ` | Comparison vs Cents/km: $${cpkClaim.toFixed(2)}` : "";
          calc.formula = `Logbook Method: $${lbCosts.toFixed(2)} running costs × ${round2(lbPct)}% business use = $${lbClaim.toFixed(2)} AUD${cmp}`;
          calc.status = "calculated";
          return;
        } else {
          if (km === null) { calc.calculated_aud = null; calc.formula = "Missing kilometres for Cents per km."; return; }
          if (km > kmMax) {
            this.addFlag(flags, resolutions, "OVER_5000_KM_CAP", "warning", `Kilometres (${round1(km)} km) exceed the ${kmMax} km/year Cents per km cap. Consider switching to the Logbook Method if you hold a valid 12-week logbook.`);
          }
          calc.calculated_aud = cpkClaim;
          calc.d1_method = "cents_per_km";
          const cmp = lbClaim !== null ? ` | Comparison vs Logbook: $${lbClaim.toFixed(2)}` : "";
          calc.formula = `Cents per km: min(${round1(km)}, ${kmMax}) km × $${kmRate.toFixed(2)}/km = $${cpkClaim.toFixed(2)} AUD${cmp}`;
          calc.status = "calculated";
          return;
        }
      }

      if (docType === "wfh_d5") {
        const hrs = getNullableNum(fields, "wfh_hours");
        if (hrs === null) { calc.calculated_aud = null; calc.formula = "Missing actual Working From Home hours."; return; }
        const hasBill = fields.has_supporting_bill === undefined || !!fields.has_supporting_bill;
        if (!hasBill) {
          this.addFlag(flags, resolutions, "WFH_MISSING_SUPPORTING_BILL", "warning", "ATO requires keeping at least one supporting utility/internet bill when using the WFH fixed rate method.");
        }
        const claim = round2(hrs * wfhRate);
        calc.calculated_aud = claim;
        calc.formula = `${round2(hrs)} WFH hrs × $${wfhRate.toFixed(2)}/hr (ATO fixed rate) = $${claim.toFixed(2)} AUD`;
        calc.status = "calculated";
        return;
      }

      // General receipt expense (D3 / D4 / D5 / D9)
      const total = getNullableNum(fields, "total_amount");
      if (total === null) { calc.calculated_aud = null; calc.formula = "Missing total amount on receipt."; return; }

      const currency = String(fields.currency || "AUD").toUpperCase();
      let fx = 1.0;
      if (currency !== "AUD") {
        const fxVal = getNullableNum(fields, "exchange_rate");
        if (fxVal === null || fxVal <= 0) { calc.calculated_aud = null; calc.formula = `Waiting for exchange rate (${currency} -> AUD).`; return; }
        fx = fxVal;
      }

      const audTotal = round2(total * fx);
      const workPct = atoCat === "D9" ? 100.0 : Math.min(100.0, Math.max(0.0, getNum(fields, "work_use_percent", 100.0)));

      if (atoCat === "D9") {
        if (audTotal < 2.0) this.addFlag(flags, resolutions, "D9_UNDER_2_AUD", "error", "Donations under $2 AUD are not deductible under D9.");
        if (!fields.is_dgr) this.addFlag(flags, resolutions, "D9_VERIFY_DGR", "warning", "Confirm that the recipient organisation holds Deductible Gift Recipient (DGR) status on ABN Lookup.");
      }
      if (atoCat === "D12") {
        this.addFlag(flags, resolutions, "D12_NOTICE_OF_INTENT_REQUIRED", "warning", "MANDATORY (D12): You must lodge a 'Notice of Intent to Claim' with your super fund and receive written acknowledgment BEFORE lodging myTax, and stay within the concessional contributions cap.");
      }

      const isAsset = !!fields.is_asset;
      const partOfSet = !!fields.part_of_set_over_300;
      const identicalSet = !!fields.substantially_identical_over_300;
      const requiresDep = (atoCat !== "D9") && ((isAsset && audTotal > assetThreshold) || partOfSet || identicalSet);

      if (requiresDep) {
        const lifeYrs = getNullableNum(fields, "asset_effective_life_years");
        const depMethod = fields.depreciation_method || "diminishing_value";
        const triggerReason = (partOfSet || identicalSet) && audTotal <= assetThreshold
          ? "Item is part of a set / substantially identical items exceeding $300 AUD."
          : `Asset cost ($${audTotal.toFixed(2)} AUD) exceeds the $${assetThreshold.toFixed(2)} AUD instant deduction threshold.`;
        this.addFlag(flags, resolutions, "ASSET_DEPRECIATION_REQUIRED", "warning", `${triggerReason} ATO decline-in-value rules apply (calculated below by exact days held in ${fy}).`);

        if (lifeYrs !== null && lifeYrs > 0) {
          const { startYear, startMs, endMs } = this.getFyBoundsUtc(fy);
          const daysInFy = Math.round((endMs - startMs) / 86400000) + 1;
          let daysHeld = daysInFy;
          const mDt = String(fields.date || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
          if (mDt) {
            const pMs = Date.UTC(Number(mDt[1]), Number(mDt[2]) - 1, Number(mDt[3]));
            if (pMs >= startMs && pMs <= endMs) daysHeld = Math.round((endMs - pMs) / 86400000) + 1;
          }

          const dvDecline = Math.min(audTotal, round2(audTotal * (daysHeld / daysInFy) * (2.0 / lifeYrs)));
          const pcDecline = Math.min(audTotal, round2(audTotal * (daysHeld / daysInFy) * (1.0 / lifeYrs)));
          const dvClaim = round2(dvDecline * (workPct / 100.0));
          const pcClaim = round2(pcDecline * (workPct / 100.0));

          const useDv = String(depMethod).toLowerCase() !== "prime_cost";
          const chosenClaim = useDv ? dvClaim : pcClaim;
          const chosenLabel = useDv ? "Diminishing Value (200%)" : "Prime Cost (100%)";

          const schedule = [];
          let oav = audTotal;
          const maxYears = Math.min(6, Math.ceil(lifeYrs) + 1);
          for (let yrIdx = 0; yrIdx < maxYears && oav > 0.01; yrIdx++) {
            const y0 = startYear + yrIdx;
            const dFy = Math.round((Date.UTC(y0 + 1, 5, 30) - Date.UTC(y0, 6, 1)) / 86400000) + 1;
            const dHeld = yrIdx === 0 ? daysHeld : dFy;
            const rawDec = useDv
              ? oav * (dHeld / dFy) * (2.0 / lifeYrs)
              : audTotal * (dHeld / dFy) * (1.0 / lifeYrs);
            const dec = Math.min(oav, round2(rawDec));
            const cav = round2(oav - dec);
            schedule.push({
              fy: `FY${y0}-${String((y0 + 1) % 100).padStart(2, "0")}`,
              days_held: dHeld,
              opening_value: round2(oav),
              decline_in_value: dec,
              work_claim_aud: round2(dec * (workPct / 100.0)),
              closing_value: cav
            });
            oav = cav;
          }

          calc.calculated_aud = chosenClaim;
          calc.depreciation_method = useDv ? "diminishing_value" : "prime_cost";
          calc.days_held = daysHeld;
          calc.days_in_fy = daysInFy;
          calc.diminishing_value_claim_aud = dvClaim;
          calc.prime_cost_claim_aud = pcClaim;
          calc.depreciation_schedule = schedule;
          calc.formula = `${chosenLabel}: $${audTotal.toFixed(2)} × (${daysHeld}/${daysInFy} days) × (${useDv ? "200" : "100"}% / ${round1(lifeYrs)} yrs) × ${round1(workPct)}% work = $${chosenClaim.toFixed(2)} AUD (Alt ${useDv ? "Prime Cost" : "Diminishing Value"}: $${(useDv ? pcClaim : dvClaim).toFixed(2)})`;
          calc.status = "calculated_depreciation";
          return;
        } else {
          calc.calculated_aud = null;
          calc.formula = `Depreciating asset ($${audTotal.toFixed(2)} AUD): enter ATO 'Effective Life in Years' (e.g. Laptop=2, Monitor=4, Chair=10) to compute Decline in Value.`;
          calc.status = "needs_depreciation_life";
          return;
        }
      }

      const claimable = round2(audTotal * (workPct / 100.0));
      const fxPart = currency !== "AUD"
        ? `(${currency} ${total.toFixed(2)} × FX ${fx} = $${audTotal.toFixed(2)} AUD)`
        : `$${audTotal.toFixed(2)} AUD`;
      calc.calculated_aud = claimable;
      calc.formula = `${fxPart} × ${round1(workPct)}% work use = $${claimable.toFixed(2)} AUD`;
      calc.status = "calculated";
    }

    // ================= RECORDS CRUD, GEMINI FLASH & FILE PREVIEW =================

    async createManualRecord(profile, fy, docType, atoCategory) {
      const slug = await this.ensureProfile(profile);
      await this.ensureFy(slug, fy);
      const templates = await this.getAllTemplates();
      const tpl = templates[docType] || templates.receipt_expense;
      const fields = {};
      const confidence = {};
      for (const [k, def] of Object.entries((tpl && tpl.fields) || {})) {
        if (k === "date") { fields[k] = todayIso(); confidence[k] = 1.0; }
        else if (def.default !== undefined) { fields[k] = def.default; confidence[k] = 1.0; }
        else if (def.type === "boolean") { fields[k] = false; confidence[k] = 1.0; }
        else { fields[k] = null; confidence[k] = 0.0; }
      }
      const recordId = `rec_${utcStamp().replace("_", "")}_${randomHex(3)}`;
      const stdFileName = `${todayIso()}__${atoCategory}__manual-entry__TBD__pending.txt`;
      const relPath = `${fy}/pending_review/${stdFileName}`;
      const noteText = `[MANUAL ENTRY — No source file uploaded]\r\nDocument Type: ${docType}\r\nATO Category: ${atoCategory}\r\nCreated: ${new Date().toISOString()}\r\nEnter figures on the right and keep your supporting statement for 5 years.`;
      await idbPut("files", `${slug}::${relPath}`, { bytes: encUtf8.encode(noteText), mime: "text/plain; charset=utf-8", filename: stdFileName });

      const record = {
        id: recordId,
        profile: slug,
        financial_year: fy,
        selected_fy: fy,
        doc_type: docType,
        ato_category: atoCategory,
        status: "pending",
        tier: "pending_review",
        original_filename: stdFileName,
        stored_filename: stdFileName,
        stored_rel_path: relPath,
        sha256: "",
        file_ext: ".txt",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        extraction_method: "manual_entry",
        tokens_used: 0,
        extraction_notes: "Manual entry created with 0 tokens. Fill fields on the right and click Save Draft & Recalculate.",
        sensitive_redacted: false,
        raw_original_vault_file: null,
        raw_original_encrypted_externally: false,
        raw_text_preview: noteText,
        quality: { checked: false, quality_ok: true, issues: [], metrics: {} },
        quality_forced: false,
        fields,
        confidence,
        flag_resolutions: {}
      };
      await this.evaluateAndPersistRecord(slug, record);
      await this.logAudit(slug, "MANUAL_RECORD_CREATED", recordId, `Created manual entry (${docType} / ${atoCategory}) in ${fy}.`, false);
      return { status: "ok", record };
    }

    computeHelpRepayment(fy, repaymentIncome) {
      const ri = Math.max(0, Number(repaymentIncome || 0));
      // FY2025-26 marginal HELP system (above $67,000)
      if (String(fy || "").startsWith("FY2025") || String(fy || "") >= "FY2025-26") {
        if (ri <= 67000) return 0;
        if (ri <= 125000) return round2((ri - 67000) * 0.15);
        if (ri <= 179285) return round2(8700 + (ri - 125000) * 0.17);
        return round2(ri * 0.10);
      }
      // FY2024-25 tiered rate schedule
      const tiers = [
        [54435, 0.01], [62851, 0.02], [66621, 0.025], [70619, 0.03], [74856, 0.035],
        [79347, 0.04], [84108, 0.045], [89155, 0.05], [94504, 0.055], [100175, 0.06],
        [106186, 0.065], [112557, 0.07], [119310, 0.075], [126468, 0.08], [134057, 0.085],
        [142101, 0.09], [150627, 0.095], [159664, 0.10]
      ];
      let rate = 0;
      for (const [minInc, r] of tiers) { if (ri >= minInc) rate = r; }
      return round2(ri * rate);
    }

    computeTaxEstimate(fy, rule, summaryTotals, opts) {
      const o = Object.assign({
        residency: "resident",
        has_private_hospital: true,
        medicare_exempt: false,
        has_help_loan: false,
        extra_assessable_income_aud: 0,
        extra_tax_withheld_aud: 0
      }, opts || {});
      const rates = (rule && rule.rates) || {};
      const totalIncome = round2((summaryTotals.total_gross_income_aud || 0) + getNum(o, "extra_assessable_income_aud", 0));
      const totalDed = round2(summaryTotals.total_deductions_aud || 0);
      const taxable = Math.max(0, round2(totalIncome - totalDed));

      let baseTax = 0;
      if (o.residency === "foreign") {
        if (taxable <= 135000) baseTax = taxable * 0.30;
        else if (taxable <= 190000) baseTax = 40500 + (taxable - 135000) * 0.37;
        else baseTax = 60850 + (taxable - 190000) * 0.45;
      } else if (o.residency === "whm") {
        if (taxable <= 45000) baseTax = taxable * 0.15;
        else if (taxable <= 135000) baseTax = 6750 + (taxable - 45000) * 0.30;
        else if (taxable <= 190000) baseTax = 33750 + (taxable - 135000) * 0.37;
        else baseTax = 54100 + (taxable - 190000) * 0.45;
      } else {
        // Australian Tax Resident (Stage 3 FY2024-25 / FY2025-26 rates)
        if (taxable <= 18200) baseTax = 0;
        else if (taxable <= 45000) baseTax = (taxable - 18200) * 0.16;
        else if (taxable <= 135000) baseTax = 4288 + (taxable - 45000) * 0.30;
        else if (taxable <= 190000) baseTax = 31288 + (taxable - 135000) * 0.37;
        else baseTax = 51638 + (taxable - 190000) * 0.45;
      }
      baseTax = round2(baseTax);

      // LITO (non-refundable, residents only)
      let lito = 0;
      if (o.residency === "resident" && taxable > 0) {
        if (taxable <= 37500) lito = 700;
        else if (taxable <= 45000) lito = 700 - (taxable - 37500) * 0.05;
        else if (taxable <= 66667) lito = 325 - (taxable - 45000) * 0.015;
        else lito = 0;
        lito = Math.min(baseTax, Math.max(0, round2(lito)));
      }

      const fito = Math.min(Math.max(0, round2(baseTax - lito)), round2(summaryTotals.total_fito_aud || 0));
      const netIncomeTax = Math.max(0, round2(baseTax - lito - fito));

      // Medicare Levy (2% standard for residents unless MES exempt; low-income threshold ~27,222)
      let medicareLevy = 0;
      if (o.residency === "resident" && !o.medicare_exempt && taxable > 27222) {
        const mlRate = getNum(rates, "medicare_levy_rate", 0.02);
        medicareLevy = round2(Math.min(taxable * mlRate, (taxable - 27222) * 0.10));
      }

      // Medicare Levy Surcharge (MLS) — residents without private hospital cover
      const mlsIncome = round2(taxable + Math.max(0, summaryTotals.net_investment_loss_aud || 0));
      let mls = 0;
      let mlsRate = 0;
      if (o.residency === "resident" && !o.medicare_exempt && !o.has_private_hospital) {
        const t1 = getNum(rates, "mls_single_threshold_aud", fy === "FY2024-25" ? 97000 : 101000);
        const t2 = getNum(rates, "mls_tier2_threshold_aud", fy === "FY2024-25" ? 113000 : 118000);
        const t3 = getNum(rates, "mls_tier3_threshold_aud", fy === "FY2024-25" ? 151000 : 158000);
        if (mlsIncome > t3) mlsRate = 0.015;
        else if (mlsIncome > t2) mlsRate = 0.0125;
        else if (mlsIncome > t1) mlsRate = 0.01;
        mls = round2(mlsIncome * mlsRate);
      }

      // HELP / HECS Compulsory Repayment
      const repaymentIncome = mlsIncome;
      const helpRepayment = o.has_help_loan ? this.computeHelpRepayment(fy, repaymentIncome) : 0;

      const totalTaxAndLevies = round2(netIncomeTax + medicareLevy + mls + helpRepayment);
      const totalCredits = round2((summaryTotals.total_tax_withheld_aud || 0) + getNum(o, "extra_tax_withheld_aud", 0) + (summaryTotals.total_franking_credits_aud || 0));
      const estimatedBalance = round2(totalCredits - totalTaxAndLevies); // + = Refund, - = Payable

      return {
        settings: o,
        total_assessable_income_aud: totalIncome,
        total_deductions_aud: totalDed,
        taxable_income_aud: taxable,
        base_income_tax_aud: baseTax,
        lito_offset_aud: lito,
        fito_offset_aud: fito,
        medicare_levy_aud: medicareLevy,
        mls_rate_percent: round2(mlsRate * 100),
        mls_aud: mls,
        help_repayment_aud: helpRepayment,
        total_tax_and_levies_aud: totalTaxAndLevies,
        total_tax_credits_aud: totalCredits,
        franking_credits_aud: round2(summaryTotals.total_franking_credits_aud || 0),
        estimated_refund_or_payable_aud: estimatedBalance,
        is_refund: estimatedBalance >= 0
      };
    }

    async saveTaxEstimatorSettings(profile, fy, payload) {
      const slug = safeSlug(profile, "personal");
      const settings = {
        residency: payload.residency || "resident",
        has_private_hospital: payload.has_private_hospital !== false,
        medicare_exempt: !!payload.medicare_exempt,
        has_help_loan: !!payload.has_help_loan,
        extra_assessable_income_aud: getNum(payload, "extra_assessable_income_aud", 0),
        extra_tax_withheld_aud: getNum(payload, "extra_tax_withheld_aud", 0)
      };
      await idbPut("state", `tax_est::${slug}::${fy}`, settings);
      return await this.getMyTaxSummary(slug, fy);
    }

    async listRecords(profile, fy) {
      const slug = safeSlug(profile, "personal");
      const items = await idbEntriesByPrefix("records", `${slug}::${fy}::`);
      return items.map((x) => x.value).sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    }

    async getRecord(profile, fy, recordId) {
      const slug = safeSlug(profile, "personal");
      let rec = await idbGet("records", `${slug}::${fy}::${recordId}`);
      if (rec) return rec;
      const all = await idbEntriesByPrefix("records", `${slug}::`);
      const found = all.find((x) => x.value && x.value.id === recordId);
      return found ? found.value : null;
    }

    async getRecordFileUrl(profile, fy, recordId) {
      const slug = safeSlug(profile, "personal");
      const rec = await this.getRecord(slug, fy, recordId);
      if (!rec) return null;
      const f = await idbGet("files", `${slug}::${rec.stored_rel_path}`);
      if (!f) return null;
      const cacheKey = `${slug}::${rec.stored_rel_path}`;
      if (this.blobUrls.has(cacheKey)) return this.blobUrls.get(cacheKey);
      const url = URL.createObjectURL(new Blob([f.bytes], { type: f.mime || "application/octet-stream" }));
      this.blobUrls.set(cacheKey, url);
      return url;
    }

    async updateRecord(profile, fy, recordId, payload) {
      const slug = safeSlug(profile, "personal");
      const rec = await this.getRecord(slug, fy, recordId);
      if (!rec) throw new Error("Record not found: " + recordId);
      if (payload.ato_category != null) rec.ato_category = payload.ato_category;
      if (payload.doc_type != null) rec.doc_type = payload.doc_type;
      if (payload.fields && typeof payload.fields === "object") rec.fields = payload.fields;
      if (payload.flag_resolutions && typeof payload.flag_resolutions === "object") rec.flag_resolutions = payload.flag_resolutions;
      if (payload.user_note != null) rec.user_note = payload.user_note;
      if (rec.status === "approved") rec.status = "pending";
      await this.evaluateAndPersistRecord(slug, rec);
      await this.logAudit(slug, "RECORD_SAVED", recordId, "User updated fields / flag resolutions.", false);
      return rec;
    }

    async approveRecord(profile, fy, recordId, payload) {
      const slug = safeSlug(profile, "personal");
      const rec = await this.updateRecord(slug, fy, recordId, payload || {});
      const actualFy = rec.financial_year || fy;
      for (const f of (rec.flags || [])) {
        if (f.code === "UNVERIFIED_FY_RULES") {
          throw new Error(`Cannot approve while ATO rules for ${actualFy} are unverified.`);
        }
        if (!f.resolved || !String(f.resolution_reason || "").trim()) {
          throw new Error(`Unresolved flag '${f.code}' requires checking Resolved and entering a reason before approval.`);
        }
      }
      rec.status = "approved";
      rec.tier = "approved";
      rec.approved_at = new Date().toISOString();
      await this.moveStoredFileIfNeeded(slug, actualFy, rec, "approved", rec.ato_category || "D5");
      await idbPut("records", `${slug}::${actualFy}::${recordId}`, rec);
      await this.logAudit(slug, "RECORD_APPROVED", recordId, `User APPROVED record to Tier 1 (${rec.ato_category}): ${rec.stored_filename}`, false);
      return rec;
    }

    async discardRecord(profile, fy, recordId, reason) {
      const slug = safeSlug(profile, "personal");
      const rec = await this.getRecord(slug, fy, recordId);
      if (!rec) throw new Error("Record not found: " + recordId);
      const actualFy = rec.financial_year || fy;
      rec.status = "discarded";
      rec.tier = "discarded";
      rec.discard_reason = reason || "Discarded by user";
      rec.updated_at = new Date().toISOString();
      await idbPut("records", `${slug}::${actualFy}::${recordId}`, rec);

      const idx = await this.getIndex(slug);
      if (idx.hashes && rec.sha256 && idx.hashes[rec.sha256]) {
        delete idx.hashes[rec.sha256];
        await this.saveIndex(slug, idx);
      }
      await this.logAudit(slug, "RECORD_DISCARDED", recordId, `User DISCARDED record (can be undone). Reason: ${reason || ""}`, false);
      return rec;
    }

    async restoreDiscardedRecord(profile, fy, recordId) {
      const slug = safeSlug(profile, "personal");
      const rec = await this.getRecord(slug, fy, recordId);
      if (!rec) throw new Error("Record not found: " + recordId);
      rec.status = "pending";
      rec.tier = "pending_review";
      rec.discard_reason = null;
      await this.evaluateAndPersistRecord(slug, rec);

      const idx = await this.getIndex(slug);
      idx.hashes = idx.hashes || {};
      if (rec.sha256) {
        idx.hashes[rec.sha256] = recordId;
        await this.saveIndex(slug, idx);
      }
      await this.logAudit(slug, "RECORD_RESTORED", recordId, "User UNDO/RESTORED discarded record back to review queue.", false);
      return rec;
    }

    async reevaluateFyRecords(profile, fy) {
      for (const rec of await this.listRecords(profile, fy)) {
        if (rec.status !== "discarded") await this.evaluateAndPersistRecord(profile, rec);
      }
    }

    async optimizeImageForVision(bytes, mime, maxDim) {
      const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
      const scale = Math.min(1.0, maxDim / bmp.width, maxDim / bmp.height);
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.filter = "grayscale(100%)";
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
      return dataUrl.split(",")[1];
    }

    async extractWithGeminiFlash(profile, fy, recordId, apiKey) {
      const key = String(apiKey || "").trim();
      if (!key) throw new Error("Missing GEMINI_API_KEY. Paste your Gemini API key to run 1-shot Flash extraction from your browser.");
      const slug = safeSlug(profile, "personal");
      const rec = await this.getRecord(slug, fy, recordId);
      if (!rec) throw new Error("Record not found: " + recordId);
      const fileObj = await idbGet("files", `${slug}::${rec.stored_rel_path}`);
      if (!fileObj) throw new Error("Original file not found in browser storage.");

      const templates = await this.getAllTemplates();
      const tpl = templates[rec.doc_type] || templates.receipt_expense;
      const prompt = "Extract ONLY the fields in this JSON schema from the attached Australian tax document. "
        + "Rules: NEVER guess or invent values; if unreadable or missing return null. "
        + "NEVER output TFN, bank account numbers, or passport numbers (redact them). "
        + 'Return strict JSON object with keys: {"fields": {...}, "confidence": {"field": 0.0-1.0}, "notes": "short note"}. Schema: '
        + JSON.stringify(tpl.fields || {});

      const parts = [{ text: prompt }];
      const ext = (rec.file_ext || "").toLowerCase();
      if ([".jpg", ".jpeg", ".png", ".bmp", ".webp"].includes(ext)) {
        const b64 = await this.optimizeImageForVision(fileObj.bytes, fileObj.mime, 1024);
        parts.push({ inline_data: { mime_type: "image/jpeg", data: b64 } });
      } else if (ext === ".pdf") {
        parts.push({ inline_data: { mime_type: "application/pdf", data: bytesToBase64(fileObj.bytes) } });
      } else {
        const masked = this.detectAndMaskSensitive(decUtf8.decode(fileObj.bytes));
        parts.push({ text: "Document text:\n" + masked.masked_text });
      }

      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { temperature: 0.0, responseMimeType: "application/json" }
        })
      });
      const respObj = await resp.json();
      if (!resp.ok) throw new Error((respObj.error && respObj.error.message) || `Gemini HTTP ${resp.status}`);

      const totalTokens = (respObj.usageMetadata && respObj.usageMetadata.totalTokenCount) || 0;
      const aiText = respObj.candidates && respObj.candidates[0] && respObj.candidates[0].content && respObj.candidates[0].content.parts && respObj.candidates[0].content.parts[0]
        ? respObj.candidates[0].content.parts[0].text : "{}";
      const parsedAi = JSON.parse(aiText);
      if (parsedAi.fields && typeof parsedAi.fields === "object") rec.fields = Object.assign({}, rec.fields || {}, parsedAi.fields);
      if (parsedAi.confidence && typeof parsedAi.confidence === "object") rec.confidence = parsedAi.confidence;
      rec.extraction_method = "gemini_2_5_flash_oneshot";
      rec.tokens_used = totalTokens;
      rec.extraction_notes = parsedAi.notes || `Extracted 1-shot with Gemini 2.5 Flash (${totalTokens} tokens).`;

      await this.evaluateAndPersistRecord(slug, rec);
      await this.logAudit(slug, "GEMINI_EXTRACTED", recordId, `1-shot extraction via Gemini Flash (${totalTokens} tokens).`, false);
      return rec;
    }

    // ================= EVIDENCE, MYTAX, EXPORTS & PORTABLE BACKUPS =================

    async listEvidence(profile, fy) {
      const slug = safeSlug(profile, "personal");
      const items = await idbEntriesByPrefix("evidence", `${slug}::${fy}::`);
      return items.map((x) => x.value).sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    }

    async saveEvidence(profile, fy, payload) {
      const slug = await this.ensureProfile(profile);
      await this.ensureFy(slug, fy);
      const evType = payload.evidence_type || "four_week_diary";
      const title = payload.title || "Substantiation Evidence";
      const id = `ev_${utcStamp().replace("_", "")}_${randomHex(2)}`;
      const ev = {
        id,
        financial_year: fy,
        evidence_type: evType,
        title,
        start_date: payload.start_date || "",
        end_date: payload.end_date || "",
        notes: payload.notes || "",
        created_at: new Date().toISOString()
      };
      if (evType === "four_week_diary") {
        const w = Number(payload.work_units || 0);
        const p = Number(payload.personal_units || 0);
        const tot = w + p;
        const pct = tot > 0 ? round1((w / tot) * 100.0) : 0;
        ev.work_units = w;
        ev.personal_units = p;
        ev.unit_label = payload.unit_label || "hours";
        ev.calculated_work_percent = pct;
        ev.summary = `4-Week Diary (${ev.start_date} to ${ev.end_date}): ${round1(w)} work / ${round1(tot)} total ${ev.unit_label} = ${pct}% substantiated work use.`;
      } else if (evType === "car_logbook_12w") {
        const oS = Number(payload.odometer_start || 0);
        const oE = Number(payload.odometer_end || 0);
        const biz = Number(payload.business_km || 0);
        const totKm = Math.max(0, oE - oS);
        const pct = totKm > 0 ? round1(Math.min(100.0, (biz / totKm) * 100.0)) : 0;
        ev.odometer_start = oS;
        ev.odometer_end = oE;
        ev.business_km = biz;
        ev.total_km = totKm;
        ev.calculated_work_percent = pct;
        ev.valid_for_years = 5;
        ev.summary = `12-Week Car Logbook (${ev.start_date} to ${ev.end_date}): ${round1(biz)} business km / ${round1(totKm)} total km = ${pct}% (valid up to 5 income years under ATO rules).`;
      }
      await idbPut("evidence", `${slug}::${fy}::${id}`, ev);
      await this.logAudit(slug, "EVIDENCE_SAVED", id, `Saved multi-year ATO substantiation evidence: ${ev.summary || title}`, false);
      return ev;
    }

    async getOtherMyTaxSections(profile, fy) {
      const slug = safeSlug(profile, "personal");
      const saved = (await idbGet("state", `mytax_other::${slug}::${fy}`)) || {};
      const defs = [
        ["RESIDENCY_STATUS", "1. Tax Residency & Part-Year Tax-Free Threshold", "Confirm Australian tax resident vs Foreign resident vs Working Holiday Maker (417/462). If you arrived/departed mid-FY, verify your exact residency start/end dates."],
        ["GOVT_PAYMENTS", "2. Australian Government Payments & Allowances (Items 5–6)", "Check Services Australia pre-fill for JobSeeker, Youth Allowance, Austudy, Parenting Payment, or Paid Parental Leave."],
        ["SUPER_ANNUITIES", "3. Australian Super Lump Sums & Income Streams (Items 7–8)", "Check super fund payment summaries for taxed/untaxed elements and applicable super tax offsets."],
        ["BANK_INTEREST", "4. Interest — Australian Bank Accounts (Item 10)", "Check ATO pre-fill from Australian banks in mid-August. Declare only your share of joint accounts."],
        ["DIVIDENDS", "5. Dividends & Franking Credits (Item 11)", "Reconcile share registry statements (Computershare/Link/Automic) & ATO pre-fill: Unfranked, Franked, Franking Credits, and TFN Withholding."],
        ["ESS", "6. Employee Share Schemes — ESS (Item 12)", "Check employer ESS statement & ATO pre-fill for taxed-upfront or tax-deferred share/option discounts."],
        ["TRUSTS_MANAGED_FUNDS", "7. Managed Funds, ETFs & Trust Distributions (Item 13 / AMMA)", "Pre-fill arrives late August–October. Cross-check AMMA/Trust statements (13U, 13C, 13Q, 18A, 20E/20O) and record AMIT cost base adjustments."],
        ["SOLE_TRADER_PSI", "8. Business / Sole Trader (ABN), Gig Economy & PSI (Items 14–16)", "Declare ABN freelance, Uber/DoorDash/AirTasker income and allowable business expenses. Check Personal Services Income (PSI) & non-commercial loss rules."],
        ["CAPITAL_GAINS", "9. Capital Gains & Losses — Shares, ETFs, Crypto, Property (Item 18)", "Verify all disposals, 50% resident discount (>12 months), and carried-forward capital losses (18V)."],
        ["FOREIGN_INCOME_CHECK", "10. Foreign Income, Foreign Assets > $50k & FITO (Item 20)", "Australian residents must declare worldwide income (dividends, employment, overseas rental, pensions) and answer the $50,000 foreign assets question (20P)."],
        ["RENTAL_CHECK", "11. Rental Properties & Room Rental (Item 21)", "Reconcile annual property agent statements, loan interest statements, apportionment for private use, and Div 40/Div 43 depreciation schedules."],
        ["OTHER_INCOME", "12. Other Income (Item 24)", "Declare crypto staking/airdrops, sharing economy (Airbnb/Camplify), jury duty, ATO interest, or taxable bonuses/prizes."],
        ["SUPER_D12", "13. Personal Super Contributions (D12)", "CRITICAL: Lodge a 'Notice of Intent to Claim' with your super fund AND receive written acknowledgment BEFORE lodging myTax. Check concessional cap."],
        ["PRIVATE_HEALTH", "14. Private Health Insurance & Medicare Levy / MLS", "Verify hospital cover statement (pre-filled) to avoid Medicare Levy Surcharge if income exceeds the MLS threshold. If on a temporary visa without Medicare, apply for a Medicare Entitlement Statement (MES)."],
        ["SPOUSE_DETAILS", "15. Spouse Details (Income, Age & Private Health)", "Required for MLS family threshold, Family Tax Benefit, and Spouse Super Contributions Tax Offset (up to $540)."],
        ["TAX_OFFSETS", "16. Tax Offsets & Rebates (T1–T9)", "Check eligibility for Seniors & Pensioners (SAPTO), Spouse Super Offset, Zone/Overseas Forces, and Early Stage Investor offsets."],
        ["HELP_HECS", "17. HELP / HECS / VSL / TSL Study & Training Loans", "Check myGov ATO loan balance; compulsory repayment is automatically calculated on Repayment Income."],
        ["INCOME_TESTS", "18. Income Tests (IT1–IT8)", "Verify Reportable Fringe Benefits (IT1), Reportable Employer Super (IT2), Net Investment Losses (IT5/IT6), and Child Support Paid (IT7) — affects MLS, HELP & offsets."]
      ];
      return defs.map(([key, title, guidance]) => {
        const s = saved[key] || {};
        return {
          key, title, guidance,
          applicable: !!s.applicable,
          checked_done: !!s.checked_done,
          amount_aud: s.amount_aud != null ? s.amount_aud : null,
          notes: s.notes || ""
        };
      });
    }

    async saveOtherMyTaxSection(profile, fy, payload) {
      const slug = safeSlug(profile, "personal");
      const key = payload.key;
      if (!key) throw new Error("Missing section key.");
      const saved = (await idbGet("state", `mytax_other::${slug}::${fy}`)) || {};
      saved[key] = {
        applicable: !!payload.applicable,
        checked_done: !!payload.checked_done,
        amount_aud: getNullableNum(payload, "amount_aud"),
        notes: payload.notes || ""
      };
      await idbPut("state", `mytax_other::${slug}::${fy}`, saved);
      await this.logAudit(slug, "MYTAX_OTHER_UPDATED", `${fy}/${key}`, `Updated extended myTax checklist section ${key}`, false);
      return await this.getOtherMyTaxSections(slug, fy);
    }

    async toggleMyTaxCheck(profile, fy, category, isDone) {
      const slug = safeSlug(profile, "personal");
      const st = (await idbGet("state", `mytax_checked::${slug}::${fy}`)) || {};
      st[category] = !!isDone;
      await idbPut("state", `mytax_checked::${slug}::${fy}`, st);
      await this.logAudit(slug, "MYTAX_STEP_CHECKED", `${fy}/${category}`, `Marked myTax section ${category} = ${isDone ? "Completed" : "Incomplete"}`, false);
      return st;
    }

    async getMyTaxSummary(profile, fy) {
      const slug = await this.ensureProfile(profile);
      await this.ensureFy(slug, fy);
      const rule = await this.getRule(fy);
      const rulesVerified = !!(rule && String(rule.status || "").toLowerCase() === "verified");
      const records = await this.listRecords(slug, fy);

      let needsVerifyCount = 0, pendingReviewCount = 0, approvedCount = 0;
      const incomeCats = ["INCOME", "BANK_DIVIDENDS", "ESS", "TRUST_FUND", "SOLE_TRADER", "CGT", "RENTAL", "FOREIGN_INCOME"];
      const deductionCats = ["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D12", "D15"];
      const cats = incomeCats.concat(deductionCats);
      const byCat = {};
      for (const c of cats) byCat[c] = [];

      for (const r of records) {
        if (r.status === "discarded") continue;
        if (r.status === "approved") {
          approvedCount++;
          const c = String(r.ato_category || "D5").toUpperCase();
          if (!byCat[c]) byCat[c] = [];
          byCat[c].push(r);
        } else if (r.tier === "needs_verification") {
          needsVerifyCount++;
        } else {
          pendingReviewCount++;
        }
      }

      const checkedState = (await idbGet("state", `mytax_checked::${slug}::${fy}`)) || {};
      const otherSections = await this.getOtherMyTaxSections(slug, fy);
      const mapping = (rule && rule.mytax_mapping) || {};
      const cards = [];
      let totalGross = 0, totalTaxWithheld = 0, totalDeductions = 0, totalWorkRelated = 0, totalFrankingCredits = 0, totalFito = 0;

      for (const cat of cats) {
        const catRecs = byCat[cat] || [];
        let sumAud = 0, sumTax = 0, sumKm = 0, sumWfhHours = 0, d1Cpk = 0, d1Lb = 0, sumFc = 0, sumFito = 0, sumCapLoss = 0;
        const sources = [];
        for (const r of catRecs) {
          const calc = r.calculation || {};
          const f = r.fields || {};
          const amt = getNum(calc, "calculated_aud", 0.0);
          sumAud += amt;
          if (cat === "INCOME") sumTax += getNum(calc, "tax_withheld_aud", 0.0);
          if (cat === "BANK_DIVIDENDS") {
            sumFc += getNum(calc, "franking_credits_aud", 0.0);
            sumTax += getNum(calc, "tfn_withholding_aud", 0.0);
          }
          if (cat === "ESS") sumTax += getNum(calc, "tfn_withholding_aud", 0.0);
          if (cat === "TRUST_FUND") {
            sumFc += getNum(calc, "franking_credits_aud", 0.0);
            sumFito += getNum(calc, "fito_aud", 0.0);
            sumTax += getNum(calc, "tfn_withholding_aud", 0.0);
          }
          if (cat === "FOREIGN_INCOME") sumFito += getNum(calc, "fito_aud", 0.0);
          if (cat === "CGT") sumCapLoss += getNum(calc, "capital_loss_aud", 0.0);
          if (cat === "D1") {
            if (calc.d1_method === "logbook") d1Lb += amt;
            else { d1Cpk += amt; sumKm += getNum(f, "kilometres", 0.0); }
          }
          if (r.doc_type === "wfh_d5") sumWfhHours += getNum(f, "wfh_hours", 0.0);
          sources.push({
            id: r.id,
            filename: r.stored_filename || r.original_filename,
            date: f.date || "",
            amount_aud: round2(amt),
            formula: calc.formula || ""
          });
        }

        let extraWarning = "";
        if (cat === "D1" && d1Cpk > 0 && d1Lb > 0) {
          extraWarning = `You have both Cents/km ($${d1Cpk.toFixed(2)}) and Logbook ($${d1Lb.toFixed(2)}) records. For a single car in the same FY, ATO allows claiming ONLY ONE method — choose the higher substantiated method.`;
          sumAud = Math.max(d1Cpk, d1Lb);
        } else if (cat === "D1" && sumKm > 5000 && rule) {
          const kmRate = getNum(rule.rates, "cents_per_km_rate", 0.88);
          sumAud = round2(5000 * kmRate);
          extraWarning = `Total annual kilometres (${sumKm} km) exceed the 5,000 km Cents/km cap -> capped at $${sumAud.toFixed(2)}. Switch to Logbook Method if you hold a valid 12-week logbook.`;
        } else if (cat === "CGT" && sumCapLoss > 0) {
          extraWarning = `Capital losses recorded: $${sumCapLoss.toFixed(2)} AUD. Capital losses can only offset capital gains and carry forward to future years (Item 18V).`;
        } else if (cat === "RENTAL" && sumAud < 0) {
          extraWarning = `Net Rental Loss (Negative Gearing): -$${Math.abs(sumAud).toFixed(2)} AUD. Remember to also reflect Net Rental Property Loss in myTax Income Tests (IT6).`;
        }

        if (incomeCats.includes(cat)) {
          totalGross += sumAud;
          totalTaxWithheld += sumTax;
          totalFrankingCredits += sumFc;
          totalFito += sumFito;
        } else {
          totalDeductions += sumAud;
          if (["D1", "D2", "D3", "D4", "D5"].includes(cat)) totalWorkRelated += sumAud;
        }

        const m = mapping[cat] || FULL_MYTAX_MAPPING[cat] || {};
        cards.push({
          category: cat,
          group: incomeCats.includes(cat) ? "income" : "deduction",
          has_data: catRecs.length > 0,
          checkbox: catRecs.length > 0 ? "Yes" : "No",
          total_aud: round2(sumAud),
          tax_withheld_aud: round2(sumTax),
          franking_credits_aud: round2(sumFc),
          fito_aud: round2(sumFito),
          capital_loss_aud: round2(sumCapLoss),
          total_km: round1(sumKm),
          total_wfh_hours: round1(sumWfhHours),
          record_count: catRecs.length,
          sources,
          section: m.section || cat,
          question: m.question || "",
          fields: m.fields || [],
          keep_records: m.keep_records || "",
          extra_warning: extraWarning,
          checked_done: !!checkedState[cat]
        });
      }

      const netInvestmentLoss = cards.reduce((acc, c) => (c.category === "RENTAL" && c.total_aud < 0 ? acc + Math.abs(c.total_aud) : acc), 0);
      const savedEst = (await idbGet("state", `tax_est::${slug}::${fy}`)) || {};
      const totalsForEst = {
        total_gross_income_aud: round2(totalGross),
        total_tax_withheld_aud: round2(totalTaxWithheld),
        total_franking_credits_aud: round2(totalFrankingCredits),
        total_fito_aud: round2(totalFito),
        total_deductions_aud: round2(totalDeductions),
        net_investment_loss_aud: round2(netInvestmentLoss)
      };

      return {
        financial_year: fy,
        rules_verified: rulesVerified,
        needs_verification_count: needsVerifyCount,
        pending_review_count: pendingReviewCount,
        approved_count: approvedCount,
        ready_to_lodge: rulesVerified && needsVerifyCount === 0 && pendingReviewCount === 0 && approvedCount > 0,
        total_gross_income_aud: round2(totalGross),
        total_tax_withheld_aud: round2(totalTaxWithheld),
        total_franking_credits_aud: round2(totalFrankingCredits),
        total_fito_aud: round2(totalFito),
        total_deductions_aud: round2(totalDeductions),
        total_work_related_expenses_aud: round2(totalWorkRelated),
        substantiation_over_300_triggered: totalWorkRelated > 300.0,
        evidence_count: (await this.listEvidence(slug, fy)).length,
        tax_estimate: this.computeTaxEstimate(fy, rule, totalsForEst, savedEst),
        cards,
        other_mytax_sections: otherSections
      };
    }

    async exportFyPackage(profile, fy) {
      const slug = safeSlug(profile, "personal");
      const stamp = utcStamp();
      const csvName = `ATO_Summary_${fy}_${stamp}.csv`;
      const zipName = `ATO_Export_${fy}_${stamp}.zip`;

      const lines = ["FinancialYear,Category,DocType,Date,SupplierOrEmployer,ABN,Description,ClaimableOrGrossAUD,TaxWithheldAUD,Formula,ApprovedFile"];
      const zipEntries = [];
      let approvedFileCount = 0;

      for (const r of await this.listRecords(slug, fy)) {
        if (r.status !== "approved") continue;
        const f = r.fields || {};
        const calc = r.calculation || {};
        lines.push([
          csvEsc(fy), csvEsc(r.ato_category), csvEsc(r.doc_type), csvEsc(f.date || ""),
          csvEsc(f.supplier_name || f.employer_name || ""), csvEsc(f.abn || ""),
          csvEsc(f.description || f.period_label || ""),
          getNum(calc, "calculated_aud", 0.0).toFixed(2),
          getNum(calc, "tax_withheld_aud", 0.0).toFixed(2),
          csvEsc(calc.formula || ""), csvEsc(r.stored_filename || "")
        ].join(","));

        if (r.stored_rel_path && !r.stored_rel_path.startsWith("confidential")) {
          const fo = await idbGet("files", `${slug}::${r.stored_rel_path}`);
          if (fo && fo.bytes) {
            zipEntries.push({
              name: `approved_receipts/${this.getApprovedSubfolder(r.ato_category)}/${r.stored_filename}`,
              bytes: fo.bytes
            });
            approvedFileCount++;
          }
        }
      }

      // UTF-8 BOM for clean Excel compatibility
      const csvStr = "\uFEFF" + lines.join("\r\n") + "\r\n";
      const csvBytes = encUtf8.encode(csvStr);
      zipEntries.unshift({ name: csvName, bytes: csvBytes });

      for (const ev of await this.listEvidence(slug, fy)) {
        zipEntries.push({
          name: `substantiation_evidence/${ev.id}.json`,
          bytes: encUtf8.encode(JSON.stringify(ev, null, 2))
        });
      }

      const zipBytes = buildZipBytes(zipEntries);
      await idbPut("exports", `${slug}::${fy}::${csvName}`, { filename: csvName, mime: "text/csv; charset=utf-8", bytes: csvBytes });
      await idbPut("exports", `${slug}::${fy}::${zipName}`, { filename: zipName, mime: "application/zip", bytes: zipBytes });

      await this.logAudit(slug, "EXPORT_CREATED", zipName, `Exported CSV + ${approvedFileCount} Tier-1 receipts + substantiation diaries (Encrypted Vault strictly excluded).`, false);
      return {
        csv_filename: csvName,
        zip_filename: zipName,
        approved_file_count: approvedFileCount,
        confidential_excluded: true
      };
    }

    async downloadExportBlob(profile, fy, filename) {
      const slug = safeSlug(profile, "personal");
      const obj = await idbGet("exports", `${slug}::${fy}::${filename}`);
      if (!obj) throw new Error("Export file not found.");
      return new Blob([obj.bytes], { type: obj.mime || "application/octet-stream" });
    }

    // Snapshots + Portable JSON Backup Export/Import (Encrypted Vault strictly excluded)
    async serializeProfileSnapshot(profile) {
      const slug = await this.ensureProfile(profile);
      const idx = await this.getIndex(slug);
      const recs = await idbEntriesByPrefix("records", `${slug}::`);
      const files = await idbEntriesByPrefix("files", `${slug}::`);
      const evs = await idbEntriesByPrefix("evidence", `${slug}::`);
      const rules = await this.getRulesMap();

      const mytaxChecked = {};
      const mytaxOther = {};
      for (const fy of (await this.listFinancialYears(slug))) {
        const c = await idbGet("state", `mytax_checked::${slug}::${fy}`);
        const o = await idbGet("state", `mytax_other::${slug}::${fy}`);
        if (c) mytaxChecked[fy] = c;
        if (o) mytaxOther[fy] = o;
      }

      return {
        format: "ato-tax-assistant-browser-backup-v2",
        profile: slug,
        created_at: new Date().toISOString(),
        index: idx,
        rules,
        records: recs.map((x) => ({ key: x.key, value: x.value })),
        files: files.map((x) => ({
          key: x.key,
          mime: x.value.mime,
          filename: x.value.filename,
          bytes_b64: bytesToBase64(x.value.bytes)
        })),
        evidence: evs.map((x) => ({ key: x.key, value: x.value })),
        mytax_checked: mytaxChecked,
        mytax_other: mytaxOther
      };
    }

    async createBackupSnapshot(profile, reason) {
      const slug = await this.ensureProfile(profile);
      const snapObj = await this.serializeProfileSnapshot(slug);
      const jsonStr = JSON.stringify(snapObj);
      const safeReason = safeSlug(reason, "manual");
      const filename = `snapshot_${utcStamp()}_${randomHex(2)}_${safeReason}.json`;
      const sizeKb = round1(encUtf8.encode(jsonStr).length / 1024.0);
      const createdAt = new Date().toISOString();

      await idbPut("backups", `${slug}::${filename}`, {
        filename,
        created_at: createdAt,
        size_kb: sizeKb,
        data_json: jsonStr
      });

      // Retain latest 20 snapshots
      const all = await this.listBackups(slug);
      for (let i = 20; i < all.length; i++) {
        await idbDelete("backups", `${slug}::${all[i].filename}`);
      }

      await this.logAudit(slug, "BACKUP_CREATED", filename, `Created browser backup snapshot (${safeReason}). Encrypted confidential vault is NOT included.`, false);
      return { filename, created_at: createdAt, size_kb: sizeKb };
    }

    async listBackups(profile) {
      const slug = safeSlug(profile, "personal");
      const items = await idbEntriesByPrefix("backups", `${slug}::`);
      return items
        .map((x) => ({ filename: x.value.filename, created_at: x.value.created_at, size_kb: x.value.size_kb }))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    }

    async getBackupJsonBlob(profile, filename) {
      const slug = safeSlug(profile, "personal");
      const bk = await idbGet("backups", `${slug}::${filename}`);
      if (!bk) throw new Error("Backup snapshot not found.");
      return new Blob([bk.data_json], { type: "application/json; charset=utf-8" });
    }

    async applySnapshotObject(profile, snapObj, sourceName) {
      const slug = await this.ensureProfile(profile);
      if (!snapObj || snapObj.format !== "ato-tax-assistant-browser-backup-v2") {
        throw new Error("Invalid backup file format.");
      }
      // Clear existing profile records/files/evidence (never touches vault or backups)
      for (const x of await idbEntriesByPrefix("records", `${slug}::`)) await idbDelete("records", x.key);
      for (const x of await idbEntriesByPrefix("files", `${slug}::`)) await idbDelete("files", x.key);
      for (const x of await idbEntriesByPrefix("evidence", `${slug}::`)) await idbDelete("evidence", x.key);

      if (snapObj.index) {
        snapObj.index.profile = slug;
        await this.saveIndex(slug, snapObj.index);
      }
      if (snapObj.rules) await idbPut("state", "rules", snapObj.rules);

      const remapPrefix = (k) => {
        const parts = String(k).split("::");
        parts[0] = slug;
        return parts.join("::");
      };
      for (const r of (snapObj.records || [])) {
        if (r.value) r.value.profile = slug;
        await idbPut("records", remapPrefix(r.key), r.value);
      }
      for (const f of (snapObj.files || [])) {
        await idbPut("files", remapPrefix(f.key), {
          mime: f.mime,
          filename: f.filename,
          bytes: base64ToBytes(f.bytes_b64)
        });
      }
      for (const e of (snapObj.evidence || [])) {
        await idbPut("evidence", remapPrefix(e.key), e.value);
      }
      for (const [fy, val] of Object.entries(snapObj.mytax_checked || {})) {
        await idbPut("state", `mytax_checked::${slug}::${fy}`, val);
      }
      for (const [fy, val] of Object.entries(snapObj.mytax_other || {})) {
        await idbPut("state", `mytax_other::${slug}::${fy}`, val);
      }
      await this.logAudit(slug, "BACKUP_RESTORED", sourceName, `Restored profile state from backup ${sourceName}`, true);
      return { restored: true, snapshot: sourceName };
    }

    async restoreBackupSnapshot(profile, filename) {
      const slug = safeSlug(profile, "personal");
      const bk = await idbGet("backups", `${slug}::${filename}`);
      if (!bk) throw new Error("Backup snapshot not found: " + filename);
      await this.createBackupSnapshot(slug, "pre-restore");
      return await this.applySnapshotObject(slug, JSON.parse(bk.data_json), filename);
    }

    async importPortableBackup(profile, jsonText, filename) {
      const slug = safeSlug(profile, "personal");
      await this.createBackupSnapshot(slug, "pre-import");
      return await this.applySnapshotObject(slug, JSON.parse(jsonText), filename || "imported.json");
    }

    // ================= UNIFIED API ROUTER (MATCHES AtoHttpServer.cs) =================

    async handleApi(fullUrl, method, body) {
      await this.init();
      const u = new URL(fullUrl, global.location.origin);
      const path = u.pathname;
      const profile = u.searchParams.get("profile") || "personal";
      const fy = u.searchParams.get("fy") || "FY2025-26";
      const m = (method || "GET").toUpperCase();

      if (path === "/api/bootstrap" && m === "GET") {
        return {
          profiles: await this.listProfiles(),
          financial_years: await this.listFinancialYears(profile),
          rules: await this.getAllRules(),
          templates: await this.getAllTemplates(),
          vault: await this.getVaultStatus(profile),
          backups: await this.listBackups(profile),
          workspace_root: "Browser-Local (IndexedDB)",
          mode: "browser-local"
        };
      }
      if (path === "/api/profiles" && m === "POST") {
        if (!body || !String(body.name || "").trim()) throw new Error("Please enter a profile name.");
        await this.ensureProfile(body.name);
        return { profiles: await this.listProfiles() };
      }
      if (path === "/api/years/create" && m === "POST") {
        return await this.createFinancialYear(profile, body && body.start_year);
      }
      if (path === "/api/records" && m === "GET") {
        return { records: await this.listRecords(profile, fy) };
      }
      if (path === "/api/upload" && m === "POST") {
        return await this.ingestFile(
          profile,
          (body && body.filename) || "document.txt",
          (body && body.content_base64) || "",
          (body && body.doc_type) || "receipt_expense",
          (body && body.ato_category) || "D5",
          (body && body.fy) || fy,
          !!(body && body.force_upload)
        );
      }
      if (path === "/api/records/create-manual" && m === "POST") {
        return await this.createManualRecord(profile, (body && body.fy) || fy, (body && body.doc_type) || "receipt_expense", (body && body.ato_category) || "D5");
      }
      if (path === "/api/records/update" && m === "POST") {
        return { record: await this.updateRecord(profile, fy, body.id, body) };
      }
      if (path === "/api/records/approve" && m === "POST") {
        return { record: await this.approveRecord(profile, fy, body.id, body) };
      }
      if (path === "/api/records/discard" && m === "POST") {
        return { record: await this.discardRecord(profile, fy, body.id, body.reason) };
      }
      if (path === "/api/records/restore" && m === "POST") {
        return { record: await this.restoreDiscardedRecord(profile, fy, body.id) };
      }
      if (path === "/api/records/gemini-extract" && m === "POST") {
        return { record: await this.extractWithGeminiFlash(profile, fy, body.id, body.api_key) };
      }
      if (path === "/api/evidence" && m === "GET") {
        return { items: await this.listEvidence(profile, fy) };
      }
      if (path === "/api/evidence/save" && m === "POST") {
        return { evidence: await this.saveEvidence(profile, fy, body || {}) };
      }
      if (path === "/api/backups" && m === "GET") {
        return { backups: await this.listBackups(profile) };
      }
      if (path === "/api/backups/create" && m === "POST") {
        return await this.createBackupSnapshot(profile, (body && body.reason) || "manual");
      }
      if (path === "/api/backups/restore" && m === "POST") {
        return await this.restoreBackupSnapshot(profile, body && body.filename);
      }
      if (path === "/api/rules/verify" && m === "POST") {
        return { rule: await this.verifyRule(profile, (body && body.fy) || fy, body && body.verified_by, body && body.rates) };
      }
      if (path === "/api/mytax/summary" && m === "GET") {
        return await this.getMyTaxSummary(profile, fy);
      }
      if (path === "/api/mytax/check" && m === "POST") {
        return await this.toggleMyTaxCheck(profile, fy, body && body.category, !!(body && body.done));
      }
      if (path === "/api/mytax/other" && m === "POST") {
        return { other_mytax_sections: await this.saveOtherMyTaxSection(profile, fy, body || {}) };
      }
      if (path === "/api/mytax/estimate" && m === "POST") {
        return await this.saveTaxEstimatorSettings(profile, fy, body || {});
      }
      if (path === "/api/export" && m === "POST") {
        return await this.exportFyPackage(profile, fy);
      }
      if (path === "/api/vault/status" && m === "GET") {
        return await this.getVaultStatus(profile);
      }
      if (path === "/api/vault/setup" && m === "POST") {
        return await this.setupVault(profile, body && body.passphrase);
      }
      if (path === "/api/vault/unlock" && m === "POST") {
        await this.authenticateVault(profile, body && body.passphrase, body && body.totp, (body && body.reason) || "Unlock vault");
        return await this.getVaultStatus(profile);
      }
      if (path === "/api/vault/lock" && m === "POST") {
        await this.lockVault(profile);
        return await this.getVaultStatus(profile);
      }
      if (path === "/api/vault/save" && m === "POST") {
        return await this.saveConfidentialData(profile, (body && body.category) || "passport", (body && body.fields) || {}, body && body.passphrase, body && body.totp);
      }
      if (path === "/api/vault/read" && m === "POST") {
        const cat = (body && body.category) || "passport";
        const fields = await this.readConfidentialData(profile, cat, body && body.passphrase, body && body.totp, (body && body.reason) || ("Read " + cat));
        return { category: cat, fields };
      }
      if (path === "/api/vault/fill-passport" && m === "POST") {
        return await this.fillPlaceholdersFromPassport(profile, body && body.template_text, body && body.passphrase, body && body.totp, (body && body.reason) || "Fill from passport vault");
      }
      if (path === "/api/audit" && m === "GET") {
        return { logs: await this.getAuditLogs(profile, 100) };
      }
      throw new Error("Unsupported API route: " + m + " " + path);
    }
  }

  global.AtoBrowserEngine = new BrowserAtoEngine();
})(window);
