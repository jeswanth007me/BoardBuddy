// --- 2D Circuit Diagram SVG Generator (AR-Assemply inspired) ----------------

function generateCircuitSvg(projectId, evaluation) {
  const partsMatched = evaluation.confirmedCount === evaluation.total;
  const statusWatermark = partsMatched
    ? `<rect x="420" y="8" width="245" height="26" rx="4" fill="#065f46" />
       <text x="542" y="25" fill="#ecfdf5" font-size="11" font-weight="bold" text-anchor="middle">PARTS MATCHED · KEEP POWER OFF</text>`
    : `<rect x="420" y="8" width="245" height="26" rx="4" fill="#991b1b" />
       <text x="542" y="25" fill="#fef2f2" font-size="11" font-weight="bold" text-anchor="middle">⚠️ UNCONFIRMED · DO NOT POWER</text>`;

  if (projectId === "esp32-temp") {
    return `
      <svg viewBox="0 0 680 200" class="circuit-svg" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <filter id="wire-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="1" stdDeviation="1" flood-opacity="0.3" />
          </filter>
        </defs>
        <!-- Background Grid -->
        <rect width="680" height="200" fill="#0f172a" rx="8" />
        <pattern id="dot-grid" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="8" cy="8" r="0.8" fill="#334155" />
        </pattern>
        <rect width="680" height="200" fill="url(#dot-grid)" rx="8" />

        <!-- Status Watermark -->
        ${statusWatermark}

        <!-- Breadboard Rails Indicator -->
        <line x1="20" y1="185" x2="660" y2="185" stroke="#ef4444" stroke-width="2" stroke-dasharray="4 4" opacity="0.6" />
        <text x="24" y="180" fill="#ef4444" font-size="10" font-weight="bold">+ 3.3V POWER RAIL (UNPLUGGED)</text>
        <line x1="20" y1="195" x2="660" y2="195" stroke="#38bdf8" stroke-width="2" stroke-dasharray="4 4" opacity="0.6" />
        <text x="24" y="193" fill="#38bdf8" font-size="9" font-weight="bold">- COMMON GROUND RAIL (0V)</text>

        <!-- ESP32 DevKit Module Block -->
        <rect x="30" y="35" width="160" height="130" rx="6" fill="#1e293b" stroke="#475569" stroke-width="2" />
        <rect x="30" y="35" width="160" height="24" rx="6" fill="#334155" />
        <text x="110" y="51" fill="#f8fafc" font-size="12" font-weight="bold" text-anchor="middle">ESP32 DevKit</text>
        <text x="110" y="65" fill="#94a3b8" font-size="9" text-anchor="middle">38-pin Low Voltage</text>

        <!-- ESP32 Pin Pads -->
        <circle cx="175" cy="85" r="5" fill="#ef4444" />
        <text x="165" y="89" fill="#f8fafc" font-size="11" text-anchor="end" font-family="monospace">3V3</text>

        <circle cx="175" cy="115" r="5" fill="#38bdf8" />
        <text x="165" y="119" fill="#f8fafc" font-size="11" text-anchor="end" font-family="monospace">GND</text>

        <circle cx="175" cy="145" r="5" fill="#f59e0b" />
        <text x="165" y="149" fill="#f8fafc" font-size="11" text-anchor="end" font-family="monospace">GPIO 4</text>

        <!-- 10k Pull-up Resistor Box -->
        <rect x="290" y="70" width="85" height="42" rx="4" fill="#1e293b" stroke="#eab308" stroke-width="1.5" />
        <text x="332" y="87" fill="#fef08a" font-size="10" font-weight="bold" text-anchor="middle">10 kΩ Pull-up</text>
        <text x="332" y="102" fill="#94a3b8" font-size="8" text-anchor="middle">(DATA &lt;&gt; 3V3)</text>
        <circle cx="290" cy="91" r="4" fill="#ef4444" />
        <circle cx="375" cy="91" r="4" fill="#3b82f6" />

        <!-- DHT22 Sensor Module Block -->
        <rect x="470" y="35" width="170" height="130" rx="6" fill="#1e293b" stroke="#38bdf8" stroke-width="2" />
        <rect x="470" y="35" width="170" height="24" rx="6" fill="#0369a1" />
        <text x="555" y="51" fill="#f8fafc" font-size="12" font-weight="bold" text-anchor="middle">DHT22 / AM2302</text>
        <text x="555" y="65" fill="#bae6fd" font-size="9" text-anchor="middle">Temp &amp; Humidity Sensor</text>

        <!-- DHT22 Pin Pads -->
        <circle cx="485" cy="85" r="5" fill="#ef4444" />
        <text x="496" y="89" fill="#f8fafc" font-size="10" font-family="monospace">1: VCC (3.3V)</text>

        <circle cx="485" cy="110" r="5" fill="#f59e0b" />
        <text x="496" y="114" fill="#f8fafc" font-size="10" font-family="monospace">2: DATA (Sig)</text>

        <circle cx="485" cy="130" r="4" fill="#64748b" opacity="0.6" />
        <text x="496" y="133" fill="#64748b" font-size="9" font-family="monospace">3: NC (Do not connect)</text>

        <circle cx="485" cy="150" r="5" fill="#38bdf8" />
        <text x="496" y="154" fill="#f8fafc" font-size="10" font-family="monospace">4: GND (0V)</text>

        <!-- Color-Coded Routed Wires -->
        <!-- Wire 1: 3.3V (Red) -->
        <path d="M 175 85 C 230 85, 230 45, 290 91" stroke="#ef4444" stroke-width="3" fill="none" filter="url(#wire-glow)" />
        <path d="M 175 85 C 250 85, 410 85, 485 85" stroke="#ef4444" stroke-width="3" fill="none" filter="url(#wire-glow)" />
        <text x="240" y="78" fill="#fca5a5" font-size="9" font-weight="bold">3.3V VCC (Red)</text>

        <!-- Wire 2: GND (Cyan/Black) -->
        <path d="M 175 115 C 260 115, 390 150, 485 150" stroke="#38bdf8" stroke-width="3" fill="none" filter="url(#wire-glow)" />
        <text x="240" y="132" fill="#7dd3fc" font-size="9" font-weight="bold">GND 0V (Black)</text>

        <!-- Wire 3: DATA Signal (Yellow) -->
        <path d="M 175 145 C 260 145, 400 110, 485 110" stroke="#f59e0b" stroke-width="3" fill="none" filter="url(#wire-glow)" />
        <text x="240" y="152" fill="#fde047" font-size="9" font-weight="bold">GPIO4 &lt;&gt; DATA (Yellow)</text>

        <!-- Wire 4: Resistor pull-up to DATA (Blue) -->
        <path d="M 375 91 C 420 91, 440 110, 485 110" stroke="#3b82f6" stroke-width="2.5" fill="none" stroke-dasharray="3 3" />
      </svg>
    `;
  }

  if (projectId === "led-blinker") {
    return `
      <svg viewBox="0 0 680 200" class="circuit-svg" xmlns="http://www.w3.org/2000/svg">
        <rect width="680" height="200" fill="#0f172a" rx="8" />
        ${statusWatermark}
        <!-- ESP32 Module -->
        <rect x="30" y="35" width="150" height="130" rx="6" fill="#1e293b" stroke="#475569" stroke-width="2" />
        <rect x="30" y="35" width="150" height="24" rx="6" fill="#334155" />
        <text x="105" y="51" fill="#f8fafc" font-size="12" font-weight="bold" text-anchor="middle">ESP32 DevKit</text>
        <circle cx="165" cy="85" r="5" fill="#22c55e" />
        <text x="155" y="89" fill="#f8fafc" font-size="11" text-anchor="end" font-family="monospace">GPIO 2</text>
        <circle cx="165" cy="135" r="5" fill="#38bdf8" />
        <text x="155" y="139" fill="#f8fafc" font-size="11" text-anchor="end" font-family="monospace">GND</text>

        <!-- LED Component -->
        <rect x="280" y="55" width="100" height="90" rx="6" fill="#1e293b" stroke="#22c55e" stroke-width="1.5" />
        <text x="330" y="74" fill="#86efac" font-size="11" font-weight="bold" text-anchor="middle">LED (Diode)</text>
        <circle cx="295" cy="100" r="5" fill="#22c55e" />
        <text x="305" y="104" fill="#f8fafc" font-size="10">Anode (+)</text>
        <circle cx="365" cy="100" r="5" fill="#94a3b8" />
        <text x="355" y="125" fill="#94a3b8" font-size="9" text-anchor="end">Cathode (-)</text>

        <!-- Current-limiting Resistor -->
        <rect x="440" y="80" width="100" height="42" rx="4" fill="#1e293b" stroke="#eab308" stroke-width="1.5" />
        <text x="490" y="98" fill="#fde047" font-size="10" font-weight="bold" text-anchor="middle">220Ω - 330Ω</text>
        <text x="490" y="112" fill="#94a3b8" font-size="8" text-anchor="middle">Current Limiter</text>
        <circle cx="440" cy="101" r="4" fill="#94a3b8" />
        <circle cx="540" cy="101" r="5" fill="#38bdf8" />

        <!-- Wires -->
        <path d="M 165 85 C 220 85, 240 100, 295 100" stroke="#22c55e" stroke-width="3" fill="none" />
        <text x="210" y="80" fill="#86efac" font-size="9" font-weight="bold">GPIO 2 (Green)</text>
        <line x1="365" y1="100" x2="440" y2="101" stroke="#94a3b8" stroke-width="3" />
        <text x="385" y="93" fill="#cbd5e1" font-size="8">Series</text>
        <path d="M 540 101 C 600 101, 600 170, 350 170 C 220 170, 165 170, 165 135" stroke="#38bdf8" stroke-width="3" fill="none" />
        <text x="440" y="165" fill="#7dd3fc" font-size="9" font-weight="bold">Return to GND (Black)</text>
      </svg>
    `;
  }

  if (projectId === "ldr-sensor") {
    return `
      <svg viewBox="0 0 680 200" class="circuit-svg" xmlns="http://www.w3.org/2000/svg">
        <rect width="680" height="200" fill="#0f172a" rx="8" />
        ${statusWatermark}
        <!-- ESP32 Module -->
        <rect x="30" y="35" width="160" height="130" rx="6" fill="#1e293b" stroke="#475569" stroke-width="2" />
        <rect x="30" y="35" width="160" height="24" rx="6" fill="#334155" />
        <text x="110" y="51" fill="#f8fafc" font-size="12" font-weight="bold" text-anchor="middle">ESP32 DevKit</text>
        <circle cx="175" cy="75" r="5" fill="#ef4444" />
        <text x="165" y="79" fill="#f8fafc" font-size="11" text-anchor="end" font-family="monospace">3V3</text>
        <circle cx="175" cy="110" r="5" fill="#f59e0b" />
        <text x="165" y="114" fill="#f8fafc" font-size="10" text-anchor="end" font-family="monospace">GPIO 34 (ADC1)</text>
        <circle cx="175" cy="145" r="5" fill="#38bdf8" />
        <text x="165" y="149" fill="#f8fafc" font-size="11" text-anchor="end" font-family="monospace">GND</text>

        <!-- LDR & Resistor Divider -->
        <rect x="280" y="45" width="130" height="50" rx="4" fill="#1e293b" stroke="#f59e0b" stroke-width="1.5" />
        <text x="345" y="66" fill="#fde047" font-size="11" font-weight="bold" text-anchor="middle">Photoresistor (LDR)</text>
        <text x="345" y="82" fill="#94a3b8" font-size="8" text-anchor="middle">Light-sensitive</text>

        <rect x="280" y="120" width="130" height="50" rx="4" fill="#1e293b" stroke="#38bdf8" stroke-width="1.5" />
        <text x="345" y="141" fill="#7dd3fc" font-size="11" font-weight="bold" text-anchor="middle">10 kΩ Resistor</text>
        <text x="345" y="157" fill="#94a3b8" font-size="8" text-anchor="middle">Pull-down leg</text>

        <!-- Divider Junction Point -->
        <circle cx="480" cy="110" r="6" fill="#f59e0b" />
        <text x="495" y="114" fill="#fde047" font-size="10" font-weight="bold">Divider Junction</text>

        <!-- Wires -->
        <path d="M 175 75 C 220 75, 240 70, 280 70" stroke="#ef4444" stroke-width="3" fill="none" />
        <line x1="410" y1="70" x2="480" y2="110" stroke="#ef4444" stroke-width="2.5" />
        <line x1="410" y1="145" x2="480" y2="110" stroke="#38bdf8" stroke-width="2.5" />
        <path d="M 480 110 C 350 110, 240 110, 175 110" stroke="#f59e0b" stroke-width="3" fill="none" />
        <text x="210" y="103" fill="#fde047" font-size="9" font-weight="bold">Analog In (Yellow)</text>
        <path d="M 280 145 C 230 145, 210 145, 175 145" stroke="#38bdf8" stroke-width="3" fill="none" />
      </svg>
    `;
  }

  return "";
}
