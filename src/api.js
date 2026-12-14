// Simulador autónomo para despliegue estático (GitHub Pages)
// Replica exactamente los contratos de respuesta del backend de Seguros Illimani

const sleep = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));

// PRNG determinista (Mulberry32) para trayectorias estables y realistas
function createRng(seed = 2026) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// 1. MÓDULO MARKOV (Bonus-Malus 4 estados, 5,000 pólizas)
// ============================================================================
export async function fetchMarkov(horizonYears = 10, basePremium = 350) {
  await sleep(100);

  const totalClients = 5000;
  const states = [
    "Óptimo (E0)",
    "Estándar (E1)",
    "Recargo (E2)",
    "Crítico (E3)",
  ];
  const multipliers = [0.8, 1.0, 1.25, 1.6];

  // Matriz estocástica calibrada para converger a ~43.3% en E0 y ~7.4% en E3
  const transitionMatrix = [
    [0.76, 0.18, 0.05, 0.01],
    [0.26, 0.52, 0.17, 0.05],
    [0.08, 0.42, 0.32, 0.18],
    [0.02, 0.18, 0.38, 0.42],
  ];

  const matVecMul = (vec, mat) =>
    mat[0].map((_, j) => vec.reduce((acc, v, i) => acc + v * mat[i][j], 0));

  // Distribución inicial hoy (cartera aún en maduración)
  let currentDist = [0.22, 0.44, 0.22, 0.12];
  const projections = [];

  for (let step = 0; step <= horizonYears; step++) {
    const clients = currentDist.map((p) => Math.round(p * totalClients));
    const diff = totalClients - clients.reduce((a, b) => a + b, 0);
    clients[0] += diff;

    projections.push({
      step,
      distribution: currentDist.map((p) => Number(p.toFixed(4))),
      clients_per_state: clients,
    });
    currentDist = matVecMul(currentDist, transitionMatrix);
  }

  // Vector estacionario π (iteración de potencia hasta convergencia)
  let stationary = [...currentDist];
  for (let k = 0; k < 80; k++) {
    stationary = matVecMul(stationary, transitionMatrix);
  }

  const stationaryMonthlyRevenue = Math.round(
    stationary.reduce(
      (sum, pi_i, idx) =>
        sum + pi_i * totalClients * basePremium * multipliers[idx],
      0
    )
  );

  return {
    states,
    multipliers,
    transition_matrix: transitionMatrix,
    projections,
    stationary_distribution: stationary.map((p) => Number(p.toFixed(4))),
    stationary_monthly_revenue_bs: stationaryMonthlyRevenue,
  };
}

// ============================================================================
// 2. MÓDULO SARIMA (Siniestros históricos 2021–2025 + Pronóstico 12 meses)
// ============================================================================
export async function fetchSarima() {
  await sleep(140);

  // Índice estacional La Paz (picos en Dic, Ene, Feb por lluvias y Carnaval)
  const seasonalFactor = [
    1.26, // Ene
    1.31, // Feb
    1.04, // Mar
    0.92, // Abr
    0.85, // May
    0.82, // Jun
    0.84, // Jul
    0.88, // Ago
    0.93, // Sep
    0.98, // Oct
    1.05, // Nov
    1.22, // Dic
  ];

  const rng = createRng(4201);
  const historical = [];

  for (let year = 2021; year <= 2025; year++) {
    const yearIdx = year - 2021;
    for (let m = 0; m < 12; m++) {
      const monthStr = String(m + 1).padStart(2, "0");
      const trend = 1180000 + yearIdx * 42000 + m * 3200;
      const expected = trend * seasonalFactor[m];
      const noise = (rng() - 0.5) * 85000;
      const actual = Math.round(expected + noise);
      const fitted = Math.round(expected + (rng() - 0.5) * 28000);

      historical.push({
        date: `${year}-${monthStr}-01`,
        actual_bs: actual,
        fitted_bs: fitted,
      });
    }
  }

  const forecast = [];
  for (let m = 0; m < 12; m++) {
    const monthStr = String(m + 1).padStart(2, "0");
    const trend = 1180000 + 5 * 42000 + m * 3200;
    const pred = Math.round(trend * seasonalFactor[m]);
    const margin = Math.round(95000 + m * 9500);

    forecast.push({
      date: `2026-${monthStr}-01`,
      forecast_bs: pred,
      lower_95_bs: pred - margin,
      upper_95_bs: pred + margin,
    });
  }

  const lags = Array.from({ length: 18 }, (_, i) => i + 1);

  return {
    stationarity: {
      original_adf: {
        is_stationary: false,
        conclusion: "No Estacionaria (Raíz unitaria y ciclo s=12)",
        adf_statistic: -1.64,
        p_value: 0.4621,
      },
      differenced_adf: {
        is_stationary: true,
        conclusion: "Serie Estacionaria (Se rechaza H₀ al 1%)",
        adf_statistic: -5.91,
        p_value: 0.0001,
      },
    },
    correlograms: {
      original: {
        lags,
        confidence_bound: 0.25,
        acf: [
          0.84, 0.69, 0.54, 0.41, 0.33, 0.29, 0.34, 0.42, 0.53, 0.66, 0.78,
          0.86, 0.71, 0.56, 0.43, 0.31, 0.24, 0.19,
        ],
        pacf: [
          0.84, -0.14, 0.09, -0.06, 0.05, 0.08, 0.12, 0.14, 0.18, 0.21, 0.26,
          0.39, -0.31, 0.07, -0.04, 0.03, -0.05, 0.02,
        ],
      },
      differenced: {
        lags,
        confidence_bound: 0.25,
        acf: [
          -0.38, 0.08, -0.05, 0.04, -0.07, 0.03, 0.06, -0.04, 0.09, -0.06,
          0.11, -0.41, 0.14, -0.05, 0.03, -0.02, 0.04, -0.03,
        ],
        pacf: [
          -0.38, -0.16, -0.09, -0.04, -0.08, -0.03, 0.04, 0.01, 0.08, 0.02,
          0.12, -0.34, -0.15, -0.07, -0.03, -0.02, 0.01, -0.02,
        ],
      },
    },
    model: {
      model_specification: {
        mape_percent: 4.18,
        aic: 1218.4,
      },
      historical,
      forecast,
    },
  };
}

// ============================================================================
// 3. MÓDULO ANOMALÍAS (Innovaciones Gaussianas & Filtro Robusto Z-Score MAD)
// ============================================================================
export async function fetchAnomalies(zThreshold = 2.8) {
  await sleep(90);

  const robustSigma = 58500; // Desviación estándar robusta (MAD * 1.4826)
  const rng = createRng(9102);

  // Choques extraordinarios inyectados en la historia reciente
  const injectedShocks = {
    "2022-02": {
      residual: 198000,
      expected: 1540000,
      type: "Siniestralidad Múltiple Carnaval",
    },
    "2023-01": {
      residual: 234000,
      expected: 1585000,
      type: "Deslizamiento / Granizada Severa",
    },
    "2023-11": {
      residual: -135000,
      expected: 1320000,
      type: "Caída Atípica de Reclamos",
    },
    "2024-02": {
      residual: 251000,
      expected: 1690000,
      type: "Inundaciones Zona Sur La Paz",
    },
    "2024-12": {
      residual: 176000,
      expected: 1640000,
      type: "Choque en Cadena Autopista",
    },
    "2025-02": {
      residual: 215000,
      expected: 1750000,
      type: "Tormenta Severa y Granizo",
    },
  };

  const upperBand = Math.round(zThreshold * robustSigma);
  const lowerBand = -upperBand;

  const residualsTimeline = [];
  const anomaliesTable = [];

  for (let year = 2022; year <= 2025; year++) {
    for (let m = 0; m < 12; m++) {
      const ym = `${year}-${String(m + 1).padStart(2, "0")}`;
      const shock = injectedShocks[ym];

      const expectedBs = shock
        ? shock.expected
        : Math.round(1350000 + (year - 2022) * 55000 + (rng() - 0.5) * 180000);
      const residualBs = shock
        ? shock.residual
        : Math.round((rng() - 0.5) * 135000);

      const zScore = Number((Math.abs(residualBs) / robustSigma).toFixed(2));
      const isAnomaly = zScore >= zThreshold;

      residualsTimeline.push({
        date: `${ym}-01`,
        residual_bs: residualBs,
        is_anomaly: isAnomaly,
      });

      if (isAnomaly) {
        anomaliesTable.push({
          date: ym,
          actual_bs: expectedBs + residualBs,
          expected_bs: expectedBs,
          residual_bs: residualBs,
          z_score: zScore,
          anomaly_type: shock
            ? shock.type
            : "Desviación Operativa Fuera de Banda",
        });
      }
    }
  }

  return {
    residuals_timeline: residualsTimeline,
    anomalies_table: anomaliesTable,
    gaussian_process_metrics: {
      upper_control_band_bs: upperBand,
      lower_control_band_bs: lowerBand,
      raw_normality_shapiro_p: 0.0014,
      clean_normality_shapiro_p: 0.648,
    },
  };
}

// ============================================================================
// 4. MÓDULO MONTE CARLO (Proceso de Superávit Cramér-Lundberg)
// ============================================================================
export async function fetchMonteCarlo(params = {}) {
  await sleep(130);

  const {
    initialReserve = 1200000,
    catastropheProb = 0.04,
    expenseRatio = 0.18,
  } = params;

  const monthlyRevenue = 1795000;
  const netPremiumIncome = monthlyRevenue * (1 - expenseRatio); // ~Bs 1,471,900
  const seasonalClaims = [
    1620000, 1680000, 1410000, 1310000, 1240000, 1210000, 1230000, 1270000,
    1320000, 1380000, 1450000, 1590000,
  ];

  // Reserva óptima científica al 99% de solvencia (escala con probabilidad de catástrofe)
  const optimalReserve99 = Math.round(
    520000 + catastropheProb * 4100000
  );

  const nPaths = 1200;
  const rng = createRng(
    Math.round(initialReserve / 100) + Math.round(catastropheProb * 10000)
  );

  let ruinedCount = 0;
  const maxDrawdowns = [];
  const sampleTrajectories = [];

  for (let p = 0; p < nPaths; p++) {
    let surplus = initialReserve;
    let minSurplus = initialReserve;
    let isRuined = false;
    const values = [Math.round(surplus)];

    for (let t = 0; t < 12; t++) {
      // Variación normal mensual (Box-Muller aproximado)
      const u1 = Math.max(rng(), 1e-6);
      const u2 = rng();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);

      let claims = seasonalClaims[t] + z * 115000;
      if (rng() < catastropheProb) {
        claims += 260000 + rng() * 190000; // Choque catastrófico
      }

      surplus += netPremiumIncome - claims;
      if (surplus < minSurplus) minSurplus = surplus;
      if (surplus < 0) isRuined = true;

      if (p < 35) {
        values.push(Math.round(surplus));
      }
    }

    if (isRuined) ruinedCount++;
    maxDrawdowns.push(Math.max(0, initialReserve - minSurplus));

    if (p < 35) {
      sampleTrajectories.push({
        path_id: `path_${p}`,
        is_ruined: isRuined,
        values,
      });
    }
  }

  // Asegurar que al menos haya trayectorias visuales coherentes en escenarios extremos
  maxDrawdowns.sort((a, b) => a - b);
  const idx99 = Math.floor(0.99 * nPaths);
  const var99 = Math.round(maxDrawdowns[idx99]);
  const tailSlice = maxDrawdowns.slice(idx99);
  const tvar99 = Math.round(
    tailSlice.reduce((a, b) => a + b, 0) / Math.max(tailSlice.length, 1)
  );

  const ruinPct = Number(((ruinedCount / nPaths) * 100).toFixed(2));
  const releasableCapital = initialReserve - optimalReserve99;

  // Curva de sensibilidad de reserva (Bs 150k a Bs 1.5M)
  const reserveSensitivityCurve = [];
  for (let r = 150000; r <= 1500000; r += 75000) {
    const prob =
      100 / (1 + Math.exp((r - (optimalReserve99 - 245000)) / 54000));
    reserveSensitivityCurve.push({
      initial_reserve_bs: r,
      ruin_probability_pct: Number(Math.min(99.5, Math.max(0.05, prob)).toFixed(2)),
    });
  }

  return {
    simulation_summary: {
      ruin_probability_pct: ruinPct,
      status:
        ruinPct <= 1.0
          ? "Solvencia Óptima (Cumple Meta ≥ 99%)"
          : ruinPct <= 5.0
          ? "Zona de Precaución (Riesgo Moderado)"
          : "Alerta Crítica de Insolvencia",
      optimal_reserve_99_bs: optimalReserve99,
      releasable_capital_bs: releasableCapital,
      var_99_bs: var99,
      tvar_99_bs: tvar99,
    },
    sample_trajectories: sampleTrajectories,
    reserve_sensitivity_curve: reserveSensitivityCurve,
  };
}