import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  Droplet, MapPin, Phone, MessageCircle, Search, UserPlus,
  Siren, Activity, Check, X, ChevronRight, Users, Radio, Send,
  Flag, Lock, ShieldAlert, Heart, Bell, Eye, EyeOff,
  ShieldCheck, Building2, ArrowRight, Clock, FileCheck2, UserCheck, Home, RefreshCw
} from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

/* ---------- design tokens ---------- */
const C = {
  bg: "#14100D",
  surface: "#1D1613",
  surfaceRaised: "#271D19",
  line: "#3A2C26",
  garnet: "#C6293D",
  garnetDeep: "#8F1F2C",
  garnetSoft: "rgba(198,41,61,0.14)",
  gold: "#E8A33D",
  goldSoft: "rgba(232,163,61,0.14)",
  green: "#4E9A6E",
  greenSoft: "rgba(78,154,110,0.14)",
  paper: "#F5EDE4",
  muted: "#A6968D",
  faint: "#6E5F58",
};

const FONT_IMPORT = `@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&display=swap');`;

const BLOOD_TYPES = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"];

const PROVINCES = [
  "Bengo", "Benguela", "Bié", "Cabinda", "Cuando", "Cuando Cubango",
  "Cuanza Norte", "Cuanza Sul", "Cunene", "Huambo", "Huíla",
  "Icolo e Bengo", "Luanda", "Lunda Norte", "Lunda Sul", "Malanje",
  "Moxico", "Moxico Leste", "Namibe", "Uíge", "Zaire",
];

/* compatibility: who can donate to a given recipient type */
const CAN_DONATE_TO = {
  "O-": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
  "O+": ["O+", "A+", "B+", "AB+"],
  "A-": ["A-", "A+", "AB-", "AB+"],
  "A+": ["A+", "AB+"],
  "B-": ["B-", "B+", "AB-", "AB+"],
  "B+": ["B+", "AB+"],
  "AB-": ["AB-", "AB+"],
  "AB+": ["AB+"],
};
function compatibleDonorTypes(recipientType) {
  return BLOOD_TYPES.filter((t) => CAN_DONATE_TO[t]?.includes(recipientType));
}

const uid = () => Math.random().toString(36).slice(2, 10);
const normalizePhone = (p) => (p || "").replace(/\D/g, "");
function maskPhone(phone) {
  const raw = (phone || "").trim();
  const digits = normalizePhone(raw);
  if (digits.length <= 4) return "••••";
  const visible = digits.slice(-2);
  const plus = raw.startsWith("+") ? "+" : "";
  const headLen = digits.length > 8 ? 3 : 1;
  return `${plus}${digits.slice(0, headLen)} ••• •• ${visible}`;
}
const RATE_LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000;
const RATE_LIMIT_MAX = 3;

/* ---------- Supabase ---------- */
// Cole aqui os dois valores de Project Settings > API no painel do Supabase.
const SUPABASE_URL = "https://izdbplvpjktsswxuwsgx.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_Qz9-hQVQ54Z0KRHgWvKISA_TZbEgLJR";

async function sbFetch(path, { method = "GET", body, token, headers = {} } = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = data?.msg || data?.message || data?.error_description || res.statusText;
    throw new Error(msg);
  }
  return data;
}

// chave pública VAPID: identifica o nosso servidor aos serviços de notificação (Google/Apple/etc.)
const VAPID_PUBLIC_KEY = "BILoGMAk83entCqgCtfkOEh4yr8vV3iAX5OkdgnBgUfUUA49B4R_-w95JHGlkrzCKuyCjmXNGze3V4CfFkUIaOI";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

const authApi = {
  signUp: (email, password) =>
    sbFetch("/auth/v1/signup", { method: "POST", body: { email, password } }),
  signIn: (email, password) =>
    sbFetch("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } }),
  recover: (email) =>
    sbFetch(`/auth/v1/recover?redirect_to=${encodeURIComponent(window.location.origin)}`, {
      method: "POST",
      body: { email },
    }),
  updatePassword: (token, password) =>
    sbFetch("/auth/v1/user", { method: "PUT", token, body: { password } }),
  getUser: (token) => sbFetch("/auth/v1/user", { token }),
  refreshToken: (refreshToken) =>
    sbFetch("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: refreshToken } }),
};

function translateAuthError(msg = "") {
  if (/invalid login credentials/i.test(msg)) return "Email ou senha incorretos.";
  if (/already registered|already been registered/i.test(msg)) return "Já existe uma conta com este email. Experimente \"Entrar\" ou \"Esqueci a senha\".";
  if (/password.*(at least|short)/i.test(msg)) return "A senha deve ter pelo menos 6 caracteres.";
  if (/rate limit|too many/i.test(msg)) return "Muitas tentativas. Espere um minuto e tente de novo.";
  if (/email not confirmed/i.test(msg)) return "Confirme primeiro o seu email (verifique o spam).";
  if (/valid email|invalid.*email/i.test(msg)) return "Escreva um email válido.";
  return msg;
}

/* manter a sessão guardada no telemóvel, para não pedir login sempre que reabre a app */
const SESSION_KEY = "mainga_session";
function persistSession(session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* localStorage indisponível (ex: modo privado). Sessão só dura enquanto a aba estiver aberta */
  }
}
function loadPersistedSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function clearPersistedSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* nada a fazer */
  }
}

/* mapear entre snake_case (base de dados) e camelCase (usado na app) */
const DONATION_INTERVAL_DAYS = { masculino: 90, feminino: 120, default: 90 };

function donorEligibleDate(lastDonationDate, sex) {
  if (!lastDonationDate) return null;
  const d = new Date(lastDonationDate);
  const days = DONATION_INTERVAL_DAYS[sex] || DONATION_INTERVAL_DAYS.default;
  d.setDate(d.getDate() + days);
  return d;
}
function donorIsEligible(donor) {
  const elig = donorEligibleDate(donor.lastDonationDate, donor.sex);
  return !elig || elig.getTime() <= Date.now();
}

const INSTITUTION_KINDS = {
  banco_de_sangue: "Banco de sangue",
  hospital: "Hospital",
  clinica: "Clínica",
  ong: "ONG / associação",
  outra: "Outra",
};

function thanksFromRow(row, myUserId) {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    name: row.author_name || "Anónimo",
    province: row.province || "",
    message: row.message,
    approved: !!row.approved,
    mine: !!myUserId && row.user_id === myUserId,
    createdAt: new Date(row.created_at).getTime(),
  };
}

function institutionFromRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    kind: row.kind,
    province: row.province,
    municipio: row.municipio,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    address: row.address || "",
    responsibleName: row.responsible_name || "",
    responsibleRole: row.responsible_role || "",
    licenseNumber: row.license_number || "",
    website: row.website || "",
    rejectionReason: row.rejection_reason || "",
    status: row.status || "aprovada",
    createdAt: row.created_at ? new Date(row.created_at).getTime() : 0,
  };
}

function donorFromRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    bloodType: row.blood_type,
    age: row.age,
    sex: row.sex,
    whatsapp: row.whatsapp,
    diaspora: row.diaspora,
    province: row.province,
    city: row.city,
    available: row.available,
    lastDonationDate: row.last_donation_date,
    partnerInstitution: row.partner_institution,
    institutionId: row.institution_id,
    createdAt: new Date(row.created_at).getTime(),
  };
}
function donorToRow(donor, userId) {
  return {
    user_id: userId,
    name: donor.name,
    blood_type: donor.bloodType,
    age: donor.age,
    sex: donor.sex,
    whatsapp: donor.whatsapp,
    diaspora: donor.diaspora,
    province: donor.province,
    city: donor.city,
    available: donor.available,
    phone: donor.phone,
    last_donation_date: donor.lastDonationDate || null,
    partner_institution: donor.partnerInstitution || null,
    institution_id: donor.institutionId || null,
  };
}
function requestFromRow(row) {
  return {
    id: row.id,
    requesterUserId: row.requester_user_id,
    place: row.place,
    bloodType: row.blood_type,
    province: row.province,
    city: row.city,
    units: row.units,
    urgency: row.urgency,
    notes: row.notes,
    status: row.status,
    approved: row.approved,
    reportCount: row.report_count,
    contactPhone: row.contact_phone,
    createdAt: new Date(row.created_at).getTime(),
  };
}
function requestToRow(req, userId) {
  return {
    requester_user_id: userId,
    place: req.place,
    blood_type: req.bloodType,
    province: req.province,
    city: req.city,
    units: req.units,
    urgency: req.urgency,
    notes: req.notes,
    contact_phone: req.contactPhone,
  };
}

const DONOR_COLUMNS = "id,user_id,name,blood_type,age,sex,whatsapp,diaspora,province,city,available,last_donation_date,partner_institution,institution_id,created_at";

const api = {
  donors: {
    list: (token) => sbFetch(`/rest/v1/donors?select=${DONOR_COLUMNS}&order=created_at.desc`, { token }),
    insert: (token, row) =>
      sbFetch("/rest/v1/donors", { method: "POST", token, body: row, headers: { Prefer: "return=representation" } }),
    remove: (token, id) => sbFetch(`/rest/v1/donors?id=eq.${id}`, { method: "DELETE", token }),
  },
  requests: {
    list: (token) => sbFetch("/rest/v1/requests?select=*&order=created_at.desc", { token }),
    insert: (token, row) =>
      sbFetch("/rest/v1/requests", { method: "POST", token, body: row, headers: { Prefer: "return=representation" } }),
    close: (token, id) => sbFetch(`/rest/v1/requests?id=eq.${id}`, { method: "PATCH", token, body: { status: "resolvido" } }),
    approve: (token, id) => sbFetch(`/rest/v1/requests?id=eq.${id}`, { method: "PATCH", token, body: { approved: true } }),
    remove: (token, id) => sbFetch(`/rest/v1/requests?id=eq.${id}`, { method: "DELETE", token }),
  },
  reports: {
    insert: (token, requestId, userId) =>
      sbFetch("/rest/v1/reports", { method: "POST", token, body: { request_id: requestId, reporter_user_id: userId } }),
  },
  admins: {
    check: async (token, userId) => {
      const rows = await sbFetch(`/rest/v1/admins?user_id=eq.${userId}&select=user_id`, { token });
      return Array.isArray(rows) && rows.length > 0;
    },
  },
  verifiedRequesters: {
    list: (token) => sbFetch("/rest/v1/verified_requesters?select=*", { token }),
    add: (token, userId, institutionName) =>
      sbFetch("/rest/v1/verified_requesters", { method: "POST", token, body: { user_id: userId, institution_name: institutionName } }),
    remove: (token, userId) =>
      sbFetch(`/rest/v1/verified_requesters?user_id=eq.${userId}`, { method: "DELETE", token }),
  },
  revealContact: (token, donorId) =>
    sbFetch("/rest/v1/rpc/reveal_donor_contact", { method: "POST", token, body: { target_donor_id: donorId } }),
  thanks: {
    list: (token) => sbFetch("/rest/v1/thanks?select=*&order=created_at.desc&limit=200", { token }),
    insert: (token, row) =>
      sbFetch("/rest/v1/thanks", { method: "POST", token, body: row, headers: { Prefer: "return=representation" } }),
    approve: (token, id) => sbFetch(`/rest/v1/thanks?id=eq.${id}`, { method: "PATCH", token, body: { approved: true } }),
    remove: (token, id) => sbFetch(`/rest/v1/thanks?id=eq.${id}`, { method: "DELETE", token }),
  },
  institutions: {
    listPublic: () => sbFetch("/rest/v1/institutions_public?select=*&order=name"),
    listVisible: (token) => sbFetch("/rest/v1/institutions?select=*&order=created_at.desc", { token }),
    // Os campos novos (responsável, morada, alvará/NIF, link, motivo) precisam do ficheiro
    // supabase/institution_verification.sql. Se ainda não foi executado, volta aos campos antigos.
    apply: async (token, row) => {
      const post = (body) =>
        sbFetch("/rest/v1/institutions", { method: "POST", token, body, headers: { Prefer: "return=representation" } });
      try {
        return await post(row);
      } catch (err) {
        if (!/column|schema cache|PGRST204/i.test(err.message)) throw err;
        const { address, responsible_name, responsible_role, license_number, website, ...base } = row;
        return post(base);
      }
    },
    resubmit: async (token, id, row) => {
      const patch = (body) =>
        sbFetch(`/rest/v1/institutions?id=eq.${id}`, { method: "PATCH", token, body, headers: { Prefer: "return=representation" } });
      try {
        return await patch({ ...row, status: "pendente", rejection_reason: null });
      } catch (err) {
        if (!/column|schema cache|PGRST204/i.test(err.message)) throw err;
        const { address, responsible_name, responsible_role, license_number, website, ...base } = row;
        return patch({ ...base, status: "pendente" });
      }
    },
    setStatus: async (token, id, status, reason) => {
      const patch = (body) =>
        sbFetch(`/rest/v1/institutions?id=eq.${id}`, { method: "PATCH", token, body });
      try {
        return await patch({ status, rejection_reason: status === "rejeitada" ? (reason || null) : null });
      } catch (err) {
        if (!/column|schema cache|PGRST204/i.test(err.message)) throw err;
        return patch({ status });
      }
    },
  },
  pushSubscriptions: {
    upsert: (token, row) =>
      sbFetch("/rest/v1/push_subscriptions?on_conflict=endpoint", {
        method: "POST",
        token,
        body: row,
        headers: { Prefer: "resolution=merge-duplicates" },
      }),
    remove: (token, endpoint) =>
      sbFetch(`/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`, { method: "DELETE", token }),
  },
};

/* ---------- tiny UI atoms ---------- */
function BrandLogo({ size = 32, style }) {
  return <img src="/logo-mainga.png" alt="" aria-hidden="true" height={size} style={{ height: size, width: "auto", display: "block", ...style }} />;
}

function PulseLine({ w = 100, color = C.garnet, animate = true }) {
  return (
    <svg width={w} height="18" viewBox="0 0 100 18" fill="none" style={{ display: "block" }}>
      <path
        d="M0 9 H30 L36 2 L42 16 L48 4 L53 9 H100"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength="1"
        style={
          animate
            ? {
                strokeDasharray: 1,
                strokeDashoffset: 1,
                animation: "pulseDraw 2.4s ease-in-out infinite",
              }
            : {}
        }
      />
    </svg>
  );
}

function Badge({ children, tone = "garnet" }) {
  const map = {
    garnet: { bg: C.garnetSoft, fg: C.garnet },
    gold: { bg: C.goldSoft, fg: C.gold },
    green: { bg: C.greenSoft, fg: C.green },
    muted: { bg: "rgba(166,150,141,0.12)", fg: C.muted },
  };
  const s = map[tone];
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold"
      style={{ background: s.bg, color: s.fg, fontFamily: "'JetBrains Mono', monospace" }}
    >
      {children}
    </span>
  );
}

function BloodBadge({ type, selected, onClick, size = "md" }) {
  const dims = size === "lg" ? "w-16 h-16 text-lg" : "w-12 h-12 text-sm";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${dims} rounded-full flex items-center justify-center font-bold transition-all`}
      style={{
        fontFamily: "'JetBrains Mono', monospace",
        background: selected ? C.garnet : C.surfaceRaised,
        color: selected ? C.paper : C.muted,
        border: `1.5px solid ${selected ? C.garnet : C.line}`,
        boxShadow: selected ? `0 0 0 4px ${C.garnetSoft}` : "none",
      }}
    >
      {type}
    </button>
  );
}

function Field({ label, children }) {
  return (
    <label className="block mb-4">
      <span
        className="block text-xs font-semibold mb-1.5 uppercase tracking-wide"
        style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}
      >
        {label}
      </span>
      {children}
    </label>
  );
}

const inputStyle = {
  background: C.surfaceRaised,
  color: C.paper,
  border: `1px solid ${C.line}`,
};
const inputClass =
  "w-full px-3.5 py-2.5 rounded-lg outline-none text-sm focus:ring-2 transition-shadow";

function Btn({ children, onClick, variant = "primary", type = "button", full, disabled, icon: Icon }) {
  const styles = {
    primary: { background: C.garnet, color: "#fff", border: "none" },
    ghost: { background: "transparent", color: C.paper, border: `1px solid ${C.line}` },
    gold: { background: C.gold, color: "#231506", border: "none" },
    subtle: { background: C.surfaceRaised, color: C.paper, border: `1px solid ${C.line}` },
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-semibold text-sm transition-transform active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none ${full ? "w-full" : ""}`}
      style={styles[variant]}
    >
      {Icon && <Icon size={16} strokeWidth={2.4} />}
      {children}
    </button>
  );
}

function whatsappLink(phone, text) {
  const clean = (phone || "").replace(/[^\d+]/g, "");
  return `https://wa.me/${clean.replace(/^\+/, "")}?text=${encodeURIComponent(text)}`;
}

const SITE_URL = "https://doarmainga.com";

// mensagem pronta para WhatsApp: clara, com o que importa e o link do site
function buildShareText(r, verifiedName) {
  const head = r.urgency === "critica" ? "🚨 URGENTE" : "🩸 Pedido de sangue";
  return (
    `${head}: precisa-se de sangue ${r.bloodType} em ${r.place}, ${r.city} (${r.province}). ` +
    `${r.units} unidade${r.units > 1 ? "s" : ""}.` +
    `${verifiedName ? ` Pedido verificado (${verifiedName}).` : ""}\n` +
    `Contacto: ${r.contactPhone}\n` +
    `Veja e partilhe: ${SITE_URL}\n` +
    `Uma partilha pode salvar uma vida.`
  );
}

async function shareRequest(text) {
  buzz();
  if (typeof navigator !== "undefined" && navigator.share) {
    try { await navigator.share({ text }); return; } catch (err) { if (err?.name === "AbortError") return; }
  }
  window.open(whatsappLink("", text), "_blank", "noopener,noreferrer");
}

// aceita "923 456 789", "00244923456789" ou "+244923456789"; devolve +244… ou null se não der
function toInternationalPhone(raw) {
  let p = (raw || "").replace(/[\s().-]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (/^9\d{8}$/.test(p)) p = "+244" + p;
  return /^\+\d{8,15}$/.test(p) ? p : null;
}

/* ---------- traduções (PT / EN) ---------- */
const TR = {
  pt: {
    nav_feed: "Pedidos",
    nav_search: "Procurar",
    nav_donor: "Ser doador",
    nav_publish: "Publicar pedido",
    nav_login: "Entrar",
    nav_logout: "Sair",
    hero_eyebrow_default: "Cada pedido aqui é uma vida real à espera de ajuda. Trate este espaço com amor, empatia e verdade",
    hero_title_1: "Cada doação de sangue é uma oportunidade de salvar uma vida.",
    hero_title_2: "A próxima pode depender de você.",
    hero_stat_note: "Angola precisa de mais de",
    hero_stat_note_end: "doadores voluntários de sangue, mas atualmente conta com menos de metade desse número. A sua próxima doação pode salvar a vida de alguém que você ama.",
    stat_open: "Pedidos abertos",
    stat_critical: "Críticos agora",
    stat_donors: "Doadores em Angola",
    stat_provinces: "Províncias",
    footer_text: "Mainga 2026 é um projeto comunitário, desenvolvido para conectar pessoas que necessitam de sangue a doadores voluntários.",
    footer_about: "sobre",
    footer_privacy: "privacidade",
    footer_terms: "termos",
    footer_admin: "painel administrador",
    auth_login_title: "Entre com o seu email para continuar.",
    auth_email_label: "Email",
    auth_send_code: "Enviar código",
    auth_sending: "A enviar…",
    auth_signin: "Entrar",
    auth_signup: "Criar conta",
    auth_google: "Continuar com Google",
    auth_or: "ou",
    auth_code_label: "Código de 6 dígitos",
    auth_verifying: "A verificar…",
    auth_other_email: "Usar outro email",
    procurar_title: "Procurar doadores",
    procurar_subtitle: "Filtra por grupo sanguíneo e localização para encontrar quem está disponível e já pode doar.",
    loading: "A carregar…",
    howit_title: "Como funciona, em 3 passos",
    howit_1_t: "Regista-te",
    howit_1_d: "Grupo sanguíneo, contacto e província, em menos de 2 minutos.",
    howit_2_t: "Encontra ou publica",
    howit_2_d: "Procura um doador compatível, ou publica um pedido urgente.",
    howit_3_t: "Contacto directo",
    howit_3_d: "Fala directamente com quem precisa ou pode ajudar, sem intermediários.",
  },
  en: {
    nav_feed: "Requests",
    nav_search: "Search",
    nav_donor: "Become a donor",
    nav_publish: "Post a request",
    nav_login: "Log in",
    nav_logout: "Log out",
    hero_eyebrow_default: "Every request here is a real life waiting for help. Treat this space with love, empathy and honesty",
    hero_title_1: "Every blood donation is a chance to save a life.",
    hero_title_2: "The next one could depend on you.",
    hero_stat_note: "Angola needs more than",
    hero_stat_note_end: "voluntary blood donors, but currently has less than half that number. Your next donation could save the life of someone you love.",
    stat_open: "Open requests",
    stat_critical: "Critical now",
    stat_donors: "Donors in Angola",
    stat_provinces: "Provinces",
    footer_text: "Mainga 2026 is a community project, built to connect people who need blood with voluntary donors.",
    footer_about: "about",
    footer_privacy: "privacy",
    footer_terms: "terms",
    footer_admin: "admin panel",
    auth_login_title: "Sign in with your email to continue.",
    auth_email_label: "Email",
    auth_send_code: "Send code",
    auth_sending: "Sending…",
    auth_signin: "Sign in",
    auth_signup: "Create account",
    auth_google: "Continue with Google",
    auth_or: "or",
    auth_code_label: "6-digit code",
    auth_verifying: "Verifying…",
    auth_other_email: "Use another email",
    procurar_title: "Find donors",
    procurar_subtitle: "Filter by blood type and location to find who is available and eligible to donate.",
    loading: "Loading…",
    howit_title: "How it works, in 3 steps",
    howit_1_t: "Register",
    howit_1_d: "Blood type, contact and province, in under 2 minutes.",
    howit_2_t: "Find or post",
    howit_2_d: "Search for a compatible donor, or post an urgent request.",
    howit_3_t: "Direct contact",
    howit_3_d: "Speak directly with whoever needs or can help, no middlemen.",
  },
};
function t(lang, key) {
  return TR[lang]?.[key] ?? TR.pt[key] ?? key;
}

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "agora mesmo";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  return `há ${Math.floor(s / 86400)} d`;
}

// vibração curta no telemóvel (onde existir) para confirmar um toque importante
function buzz() {
  try { navigator.vibrate?.(14); } catch { /* sem problema */ }
}

function prefersReducedMotion() {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

// número que "sobe" até ao valor final, para dar vida às estatísticas
function useCountUp(target, duration = 900) {
  const [val, setVal] = useState(prefersReducedMotion() ? target : 0);
  useEffect(() => {
    if (typeof target !== "number" || prefersReducedMotion()) { setVal(target); return; }
    let raf;
    const start = performance.now();
    const from = 0;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      setVal(Math.round(from + (target - from) * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return typeof target === "number" ? val : target;
}

// faz a página voltar a desenhar-se a cada minuto, para os "há 5 min" se manterem certos
function useNow(ms = 60000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

// chuva de gotas de sangue: pequena celebração (ex: depois de se registar)
function DropBurst() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setVisible(false), 3600);
    return () => clearTimeout(t);
  }, []);
  const drops = useMemo(() => Array.from({ length: 16 }, (_, i) => ({
    left: 4 + (i * 6.1) % 92,
    delay: (i % 6) * 0.18,
    dur: 1.9 + (i % 5) * 0.25,
    size: 14 + (i % 4) * 5,
  })), []);
  if (!visible) return null;
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden" style={{ zIndex: 55 }} aria-hidden="true">
      {drops.map((d, i) => (
        <svg
          key={i}
          viewBox="0 0 24 32"
          style={{ position: "absolute", top: -40, left: `${d.left}%`, width: d.size, height: d.size * 1.33, animation: `dropFall ${d.dur}s ease-in ${d.delay}s both` }}
        >
          <path d="M12 1C12 1 2 14 2 21a10 10 0 0 0 20 0C22 14 12 1 12 1z" fill={i % 3 === 0 ? C.gold : C.garnet} />
        </svg>
      ))}
    </div>
  );
}

/* pequeno "apito" de dois tons, sem precisar de nenhum ficheiro de áudio */
function playCompatibleBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1175].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.16 + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.16);
      osc.stop(ctx.currentTime + i * 0.16 + 0.15);
    });
    setTimeout(() => ctx.close(), 600);
  } catch {
    /* Web Audio indisponível. Sem problema, o aviso visual continua a aparecer */
  }
}

/* bandeira de Angola (fotografia, public/flag-angola.jpg): igual em todos os dispositivos, ao contrário do emoji */
function AngolaFlag({ height = "0.62em" }) {
  return (
    <img
      src="/flag-angola.jpg"
      alt="Bandeira de Angola"
      width={150}
      height={100}
      style={{ height, width: `calc(${height} * 1.5)`, display: "inline-block", verticalAlign: "baseline", borderRadius: 3, marginLeft: "0.2em", boxShadow: "0 1px 4px rgba(0,0,0,0.5)", objectFit: "cover" }}
    />
  );
}

/* ---------- main app ---------- */
function MaingaApp() {
  const [session, setSession] = useState(null); // { token, user }
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authMode, setAuthMode] = useState("entrar"); // "entrar" | "registar" | "recuperar"
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authInfo, setAuthInfo] = useState("");
  const [authReason, setAuthReason] = useState("");
  const [lastUpdated, setLastUpdated] = useState(Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const returnViewRef = useRef(null);

  const [view, setView] = useState(() => {
    // permite abrir directamente em /privacidade, /termos ou /sobre (ex: a partir de um link partilhado,
    // ou exigido pelo ecrã de consentimento do Google OAuth)
    try {
      const path = window.location.pathname.replace(/\/$/, "");
      if (["/privacidade", "/termos", "/sobre"].includes(path)) return path.slice(1);
    } catch { /* sem problema, usa o valor por defeito */ }
    return "feed";
  });
  const [donors, setDonors] = useState([]);
  const [requests, setRequests] = useState([]);
  const [verifiedRequesters, setVerifiedRequesters] = useState({});
  const [institutionsPublic, setInstitutionsPublic] = useState([]);
  const [thanks, setThanks] = useState([]);
  const [thanksReady, setThanksReady] = useState(false);
  const [institutionsVisible, setInstitutionsVisible] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  // quem não é administrador nunca fica no painel (ex: depois de terminar a sessão)
  useEffect(() => {
    if (view === "admin" && !isAdmin) setView("feed");
  }, [view, isAdmin]);
  const [showSplash, setShowSplash] = useState(true);
  const [checkingSession, setCheckingSession] = useState(true);
  // texto de entrada (a história da Mainga): aparece sempre que o site é aberto.
  // Única excepção: logo a seguir a uma actualização automática da página, para não repetir.
  const [showIntro, setShowIntro] = useState(() => {
    try {
      if (sessionStorage.getItem("mainga_skip_intro") === "1") {
        sessionStorage.removeItem("mainga_skip_intro");
        return false;
      }
    } catch { /* sem problema */ }
    return true;
  });
  // quem já leu a história antes pode saltá-la (o botão "Saltar" só aparece a essas pessoas)
  const [returningVisitor] = useState(() => {
    try { return localStorage.getItem("mainga_story_v2") === "1"; } catch { return false; }
  });
  const finishIntro = () => {
    setShowIntro(false);
    try { localStorage.setItem("mainga_story_v2", "1"); } catch { /* sem problema */ }
  };
  // actualização automática: compara a versão deste ecrã com a que está publicada
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => {
    if (typeof __BUILD_ID__ === "undefined") return;
    const check = async (first) => {
      try {
        const r = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return;
        const { id } = await r.json();
        if (!id || id === __BUILD_ID__) return;
        const flag = `mainga_reloaded_${id}`;
        if (first && !sessionStorage.getItem(flag)) {
          // abriu uma cópia antiga: recarrega logo, uma única vez
          sessionStorage.setItem(flag, "1");
          sessionStorage.setItem("mainga_skip_intro", "1");
          window.location.reload();
        } else {
          setUpdateReady(true);
        }
      } catch { /* sem rede ou sem version.json (modo de desenvolvimento) */ }
    };
    check(true);
    const iv = setInterval(() => check(false), 120000);
    const onVisible = () => { if (document.visibilityState === "visible") check(false); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  const knownRequestIds = useRef(null);
  const [lang, setLang] = useState(() => {
    try { return localStorage.getItem("mainga_lang") || "pt"; } catch { return "pt"; }
  });
  useEffect(() => {
    try { localStorage.setItem("mainga_lang", lang); } catch { /* indisponível, sem problema */ }
  }, [lang]);
  const [userRole, setUserRole] = useState(() => {
    try { return localStorage.getItem("mainga_role") || null; } catch { return null; }
  });
  // ao mudar de página, volta ao topo (senão fica a meio da página anterior)
  const firstView = useRef(true);
  useEffect(() => {
    if (firstView.current) { firstView.current = false; return; }
    try { window.scrollTo({ top: 0, behavior: "auto" }); } catch { /* sem problema */ }
  }, [view]);

  // instalar como aplicação (Android/Chrome tem botão próprio; iPhone precisa de instruções)
  const [installEvent, setInstallEvent] = useState(null);
  const [installDismissed, setInstallDismissed] = useState(() => {
    try { return localStorage.getItem("mainga_install_dismissed") === "1"; } catch { return false; }
  });
  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setInstallEvent(e); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);
  const isStandalone = (() => {
    try { return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; } catch { return false; }
  })();
  const isIOS = (() => {
    try { return /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !window.MSStream; } catch { return false; }
  })();
  const doInstall = async () => {
    if (!installEvent) return;
    installEvent.prompt();
    try { await installEvent.userChoice; } catch { /* sem problema */ }
    setInstallEvent(null);
  };
  const dismissInstall = () => {
    setInstallDismissed(true);
    try { localStorage.setItem("mainga_install_dismissed", "1"); } catch { /* sem problema */ }
  };
  const showInstall = !isStandalone && !installDismissed && (!!installEvent || isIOS);

  const chooseRole = (role) => {
    setUserRole(role);
    try { localStorage.setItem("mainga_role", role); } catch { /* indisponível, sem problema */ }
    setView(role === "doador" ? "registar" : "publicar");
  };
  const myBloodTypeRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => setShowSplash(false), 1800);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    window.scrollTo?.({ top: 0, behavior: "instant" });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [view]);

  // link do email (recuperar senha / confirmar conta): o Supabase devolve os tokens no "#hash" do endereço
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash) return;
    const params = new URLSearchParams(hash.slice(1));

    if (params.get("error_description")) {
      showToast("Este link expirou ou já foi usado. Peça um novo em \"Esqueci a senha\".", "garnet");
      window.history.replaceState(null, "", window.location.pathname);
      return;
    }

    const accessToken = params.get("access_token");
    if (!accessToken) return;
    const refreshToken = params.get("refresh_token");
    const isRecovery = params.get("type") === "recovery";

    (async () => {
      try {
        const user = await authApi.getUser(accessToken);
        const newSession = { token: accessToken, refreshToken, user };
        setSession(newSession);
        persistSession(newSession);
        if (isRecovery) setView("redefinir");
      } catch (err) {
        showToast(`Erro ao confirmar o link: ${err.message}`, "garnet");
      } finally {
        window.history.replaceState(null, "", window.location.pathname);
      }
    })();
  }, []);

  // ao abrir a app, tenta restaurar uma sessão guardada no telemóvel
  useEffect(() => {
    // se vem de um link de email, a sessão do link tem prioridade sobre a antiga
    if (window.location.hash.includes("access_token")) { setCheckingSession(false); return; }
    const saved = loadPersistedSession();
    if (!saved?.token) { setCheckingSession(false); return; }
    (async () => {
      try {
        const user = await authApi.getUser(saved.token);
        setSession({ ...saved, user });
      } catch {
        // token expirado, tenta renovar com o refresh token, se houver
        if (!saved.refreshToken) { clearPersistedSession(); return; }
        try {
          const data = await authApi.refreshToken(saved.refreshToken);
          const newSession = { token: data.access_token, refreshToken: data.refresh_token, user: data.user };
          setSession(newSession);
          persistSession(newSession);
        } catch {
          clearPersistedSession();
        }
      } finally {
        setCheckingSession(false);
      }
    })();
  }, []);

  const showToast = useCallback((msg, tone = "green") => {
    setToast({ msg, tone });
    setTimeout(() => setToast(null), 6000);
  }, []);

  useEffect(() => {
    const handleError = (e) => {
      const msg = e?.reason?.message || e?.error?.message || e?.message || "erro desconhecido";
      showToast(`Erro técnico: ${msg}`, "garnet");
      console.error("Mainga error:", e);
    };
    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleError);
    return () => {
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleError);
    };
  }, [showToast]);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [donorRows, requestRows, verifiedRows, instPublicRows, instVisibleRows, thanksRows] = await Promise.all([
        api.donors.list(session?.token),
        api.requests.list(session?.token),
        api.verifiedRequesters.list(session?.token).catch(() => []),
        api.institutions.listPublic().catch(() => []),
        session ? api.institutions.listVisible(session.token).catch(() => []) : Promise.resolve([]),
        // se a tabela do mural ainda não existe (SQL por correr), devolve null e o mural fica escondido
        api.thanks.list(session?.token).catch(() => null),
      ]);
      const mappedRequests = (requestRows || []).map(requestFromRow);

      if (silent && knownRequestIds.current && myBloodTypeRef.current) {
        const compatibleTypesForMe = BLOOD_TYPES.filter((t) => compatibleDonorTypes(t).includes(myBloodTypeRef.current));
        const newCompatible = mappedRequests.find(
          (r) =>
            !knownRequestIds.current.has(r.id) &&
            r.status === "aberto" &&
            r.approved &&
            compatibleTypesForMe.includes(r.bloodType)
        );
        if (newCompatible) {
          playCompatibleBeep();
          showToast(`🩸 Novo pedido de ${newCompatible.bloodType} compatível consigo, em ${newCompatible.city}!`, "gold");
        }
      }
      knownRequestIds.current = new Set(mappedRequests.map((r) => r.id));

      setDonors((donorRows || []).map(donorFromRow));
      setRequests(mappedRequests);
      const vMap = {};
      (verifiedRows || []).forEach((v) => { vMap[v.user_id] = v.institution_name; });
      setVerifiedRequesters(vMap);
      setInstitutionsPublic((instPublicRows || []).map(institutionFromRow));
      setInstitutionsVisible((instVisibleRows || []).map(institutionFromRow));
      setThanksReady(Array.isArray(thanksRows));
      setThanks((thanksRows || []).map((r) => thanksFromRow(r, session?.user?.id)));
      setLastUpdated(Date.now());
    } catch (err) {
      if (!silent) showToast(`Erro ao carregar dados: ${err.message}`, "garnet");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [session, showToast]);

  useEffect(() => { loadData(); }, [loadData]);

  // mantém o endereço do browser a par das páginas legais, para poderem ser partilhadas/abertas directamente
  useEffect(() => {
    try {
      const legalPaths = { privacidade: "/privacidade", termos: "/termos", sobre: "/sobre" };
      const desired = legalPaths[view] || "/";
      if (window.location.pathname !== desired) {
        window.history.replaceState(null, "", desired);
      }
    } catch { /* sem problema */ }
  }, [view]);

  // actualiza sozinho a cada 25s, sem mostrar o ecrã "A carregar..." outra vez
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") loadData(true);
    }, 25000);
    return () => clearInterval(t);
  }, [loadData]);

  useEffect(() => {
    if (!session) { setIsAdmin(false); return; }
    api.admins.check(session.token, session.user.id).then(setIsAdmin).catch(() => setIsAdmin(false));
  }, [session]);

  const afterLogin = (data) => {
    const newSession = { token: data.access_token, refreshToken: data.refresh_token, user: data.user };
    setSession(newSession);
    persistSession(newSession);
    setPassword("");
    setView((v) => (v === "entrar" ? (returnViewRef.current || "feed") : v));
    returnViewRef.current = null;
    setAuthReason("");
  };

  const refreshFeed = async () => {
    setRefreshing(true);
    await loadData(true);
    setTimeout(() => setRefreshing(false), 500);
  };

  // pede entrada na conta e, depois de entrar, volta exactamente ao sítio onde a pessoa estava
  const requireLogin = (reason) => {
    returnViewRef.current = view;
    setAuthReason(reason);
    setAuthMode("entrar");
    setView("entrar");
  };

  const addThanks = async ({ kind, message, authorName, province }) => {
    if (!session) { requireLogin("Entre para deixar a sua mensagem. Assim evitamos mensagens falsas."); return false; }
    try {
      const rows = await api.thanks.insert(session.token, { user_id: session.user.id, kind, message, author_name: authorName, province });
      if (rows && rows[0]) setThanks((prev) => [thanksFromRow(rows[0], session.user.id), ...prev]);
      showToast("Obrigado! A sua mensagem vai aparecer depois de ser revista pela equipa.", "green");
      return true;
    } catch (err) {
      showToast(/limite|limit|3 mensagens/i.test(err.message) ? "Já enviou 3 mensagens hoje. Volte amanhã." : `Não foi possível enviar: ${err.message}`, "garnet");
      return false;
    }
  };
  const approveThanks = async (id) => {
    try {
      await api.thanks.approve(session.token, id);
      setThanks((prev) => prev.map((t) => (t.id === id ? { ...t, approved: true } : t)));
    } catch (err) { showToast(`Erro: ${err.message}`, "garnet"); }
  };
  const deleteThanks = async (id) => {
    try {
      await api.thanks.remove(session.token, id);
      setThanks((prev) => prev.filter((t) => t.id !== id));
    } catch (err) { showToast(`Erro: ${err.message}`, "garnet"); }
  };

  const submitAuth = async () => {
    setAuthLoading(true);
    setAuthError("");
    setAuthInfo("");
    try {
      const cleanEmail = email.trim().toLowerCase();

      if (authMode === "recuperar") {
        await authApi.recover(cleanEmail);
        setAuthInfo("Se este email tiver conta, enviámos um link para redefinir a senha. Verifique também o spam.");
        return;
      }

      if (password.length < 6) throw new Error("A senha deve ter pelo menos 6 caracteres.");

      if (authMode === "registar") {
        const data = await authApi.signUp(cleanEmail, password);
        if (data?.access_token) {
          afterLogin(data);
          showToast("Conta criada. Bem-vindo à Mainga!");
        } else {
          // confirmação de email ligada no Supabase
          setAuthInfo("Conta criada. Confirme o email que lhe enviámos e depois entre.");
          setAuthMode("entrar");
        }
        return;
      }

      const data = await authApi.signIn(cleanEmail, password);
      afterLogin(data);
    } catch (err) {
      setAuthError(translateAuthError(err.message));
    } finally {
      setAuthLoading(false);
    }
  };

  const saveNewPassword = async (newPassword) => {
    try {
      await authApi.updatePassword(session.token, newPassword);
      showToast("Senha atualizada com sucesso.");
      setView("feed");
      return true;
    } catch (err) {
      showToast(`Erro: ${translateAuthError(err.message)}`, "garnet");
      return false;
    }
  };

  const logout = () => {
    setSession(null);
    clearPersistedSession();
    setDonors([]);
    setRequests([]);
    setView("feed");
    setEmail("");
    setPassword("");
    setAuthMode("entrar");
    setAuthError("");
    setAuthInfo("");
  };

  const myDonor = useMemo(
    () => donors.find((d) => d.userId === session?.user?.id) || null,
    [donors, session]
  );

  useEffect(() => {
    myBloodTypeRef.current = myDonor?.bloodType || null;
  }, [myDonor]);

  const addDonor = async (donor) => {
    try {
      const [row] = await api.donors.insert(session.token, donorToRow(donor, session.user.id));
      setDonors((prev) => [donorFromRow(row), ...prev]);
      showToast("Registo guardado. Obrigado por estar pronto a doar.");
    } catch (err) {
      showToast(`Erro ao registar: ${err.message}`, "garnet");
    }
  };

  const deleteDonor = async (id) => {
    try {
      await api.donors.remove(session.token, id);
      setDonors((prev) => prev.filter((d) => d.id !== id));
      showToast("Registo apagado.");
    } catch (err) {
      showToast(`Erro ao apagar: ${err.message}`, "garnet");
    }
  };

  const addRequest = async (req) => {
    const phone = normalizePhone(req.contactPhone);
    const recentCount = requests.filter(
      (r) => normalizePhone(r.contactPhone) === phone && Date.now() - r.createdAt < RATE_LIMIT_WINDOW_MS
    ).length;
    if (phone && recentCount >= RATE_LIMIT_MAX) {
      showToast(
        `Este número já publicou ${recentCount} pedidos nas últimas 24h. Espera um pouco ou contacta-nos se for um caso real e urgente.`,
        "garnet"
      );
      return null;
    }
    try {
      const [row] = await api.requests.insert(session.token, requestToRow(req, session.user.id));
      const record = requestFromRow(row);
      setRequests((prev) => [record, ...prev]);
      return record;
    } catch (err) {
      const msg = err.message?.includes("Limite") ? err.message : `Erro ao publicar: ${err.message}`;
      showToast(msg, "garnet");
      return null;
    }
  };

  const closeRequest = async (id) => {
    try {
      await api.requests.close(session.token, id);
      setRequests((prev) => prev.map((r) => (r.id === id ? { ...r, status: "resolvido" } : r)));
      showToast("Pedido marcado como resolvido. Obrigado.");
    } catch (err) {
      showToast(`Erro: ${err.message}`, "garnet");
    }
  };

  const reportRequest = async (id) => {
    if (!session) { requireLogin("Entre para sinalizar um pedido suspeito. Assim a equipa pode confiar no aviso."); return; }
    try {
      await api.reports.insert(session.token, id, session.user.id);
      setRequests((prev) => prev.map((r) => (r.id === id ? { ...r, reportCount: (r.reportCount || 0) + 1 } : r)));
      showToast("Obrigado. Vamos rever este pedido.", "gold");
    } catch (err) {
      showToast(`Erro: ${err.message}`, "garnet");
    }
  };

  const deleteRequestAdmin = async (id) => {
    try {
      await api.requests.remove(session.token, id);
      setRequests((prev) => prev.filter((r) => r.id !== id));
      showToast("Pedido apagado.");
    } catch (err) {
      showToast(`Erro: ${err.message}`, "garnet");
    }
  };

  const approveRequest = async (id) => {
    try {
      await api.requests.approve(session.token, id);
      setRequests((prev) => prev.map((r) => (r.id === id ? { ...r, approved: true } : r)));
      showToast("Pedido aprovado. Já está visível no feed.");
    } catch (err) {
      showToast(`Erro: ${err.message}`, "garnet");
    }
  };

  const addVerifiedRequester = async (userId, institutionName) => {
    try {
      await api.verifiedRequesters.add(session.token, userId, institutionName);
      setVerifiedRequesters((prev) => ({ ...prev, [userId]: institutionName }));
      showToast("Instituição marcada como verificada.");
    } catch (err) {
      showToast(`Erro: ${err.message}`, "garnet");
    }
  };

  const myInstitution = useMemo(
    () => institutionsVisible.find((i) => i.userId === session?.user?.id) || null,
    [institutionsVisible, session]
  );

  const applyInstitution = async (form) => {
    try {
      const rows = await api.institutions.apply(session.token, { ...form, user_id: session.user.id, status: "pendente" });
      if (rows && rows[0]) setInstitutionsVisible((prev) => [institutionFromRow(rows[0]), ...prev]);
      showToast("Candidatura enviada. Vamos analisar e dar resposta em breve.", "gold");
      return true;
    } catch (err) {
      const msg = /duplicate|unique/i.test(err.message)
        ? "Já existe uma candidatura associada a esta conta."
        : err.message;
      showToast(`Erro: ${msg}`, "garnet");
      return false;
    }
  };

  const resubmitInstitution = async (id, form) => {
    try {
      const rows = await api.institutions.resubmit(session.token, id, form);
      const updated = rows && rows[0] ? institutionFromRow(rows[0]) : null;
      setInstitutionsVisible((prev) => prev.map((i) => (i.id === id ? (updated || { ...i, status: "pendente", rejectionReason: "" }) : i)));
      showToast("Candidatura reenviada. Vamos analisar de novo.", "gold");
      return true;
    } catch (err) {
      showToast(`Erro: ${err.message}`, "garnet");
      return false;
    }
  };

  // aprovar uma instituição dá-lhe automaticamente o selo "Verificado" nos pedidos que publica;
  // rejeitar ou revogar retira o selo
  const setInstitutionStatus = async (id, status, reason) => {
    const inst = institutionsVisible.find((i) => i.id === id);
    try {
      await api.institutions.setStatus(session.token, id, status, reason);
      setInstitutionsVisible((prev) => prev.map((i) => (i.id === id ? { ...i, status, rejectionReason: status === "rejeitada" ? (reason || "") : "" } : i)));
      if (inst?.userId) {
        if (status === "aprovada") {
          try { await api.verifiedRequesters.add(session.token, inst.userId, inst.name); } catch { /* já existia */ }
          setVerifiedRequesters((prev) => ({ ...prev, [inst.userId]: inst.name }));
        } else {
          try { await api.verifiedRequesters.remove(session.token, inst.userId); } catch { /* sem selo para retirar */ }
          setVerifiedRequesters((prev) => { const n = { ...prev }; delete n[inst.userId]; return n; });
        }
      }
      showToast(status === "aprovada" ? "Instituição aprovada. Os pedidos dela já aparecem com o selo Verificado." : "Instituição rejeitada. Selo retirado.");
      loadData(true);
    } catch (err) {
      showToast(`Erro: ${err.message}`, "garnet");
    }
  };

  const revealContact = async (donorId) => {
    if (!session) {
      requireLogin("Entre para ver o contacto do doador. É grátis, e protege os doadores de chamadas indevidas.");
      return null;
    }
    try {
      const rows = await api.revealContact(session.token, donorId);
      return rows && rows[0];
    } catch (err) {
      showToast(err.message, "garnet");
      return null;
    }
  };

  const enablePushNotifications = async () => {
    if (!session || !myDonor) {
      showToast("Registe-se primeiro como doador para activar avisos.", "gold");
      return;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      showToast("O seu navegador não suporta notificações push.", "garnet");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        showToast("Precisa de aceitar a permissão de notificações para activar os avisos.", "gold");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
      }
      const json = subscription.toJSON();
      await api.pushSubscriptions.upsert(session.token, {
        user_id: session.user.id,
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth_key: json.keys.auth,
        blood_type: myDonor.bloodType,
        province: myDonor.province,
      });
      showToast("Notificações activadas. Vai receber um aviso mesmo com a app fechada.");
    } catch (err) {
      showToast(`Não foi possível activar: ${err.message}`, "garnet");
    }
  };

  const stats = useMemo(() => {
    const openApproved = requests.filter((r) => r.status === "aberto" && r.approved);
    const localDonors = donors.filter((d) => !d.diaspora);
    const diasporaCount = donors.length - localDonors.length;
    const byProvince = {};
    localDonors.forEach((d) => {
      if (d.province) byProvince[d.province] = (byProvince[d.province] || 0) + 1;
    });
    return {
      totalDonors: localDonors.length,
      diasporaCount,
      openRequests: openApproved.length,
      criticalOpen: openApproved.filter((r) => r.urgency === "critica").length,
      byProvince,
    };
  }, [donors, requests]);

  const sharedStyle = (
    <style>{`
      ${FONT_IMPORT}
      @keyframes pulseDraw {
        0% { stroke-dashoffset: 1; opacity: .3; }
        45% { stroke-dashoffset: 0; opacity: 1; }
        55% { stroke-dashoffset: 0; opacity: 1; }
        100% { stroke-dashoffset: -1; opacity: .3; }
      }
      @keyframes pulseDot {
        0%, 100% { transform: scale(1); opacity: 1; }
        50% { transform: scale(1.6); opacity: 0.4; }
      }
      @keyframes fadeUp { from { opacity:0; transform:translateY(6px);} to {opacity:1; transform:translateY(0);} }
      .fadeUp { animation: fadeUp .35s ease both; }
      @keyframes spin { to { transform: rotate(360deg); } }
      @keyframes dropFall { 0% { transform: translateY(0) rotate(-8deg); opacity: 0; } 12% { opacity: 1; } 100% { transform: translateY(115vh) rotate(14deg); opacity: 0; } }
      @keyframes skeletonPulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
      .skeleton { animation: skeletonPulse 1.4s ease-in-out infinite; }
      button:focus-visible, a:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible, summary:focus-visible { outline: 2px solid ${C.gold}; outline-offset: 2px; }
      @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; scroll-behavior: auto !important; } }
      .mainga-tiles { filter: invert(1) hue-rotate(180deg) brightness(0.85) contrast(0.9) saturate(0.45); }
      .pm-wrap { background: transparent; border: none; }
      .pm { width: 100%; height: 100%; border-radius: 50%; display: flex; align-items: center; justify-content: center;
            font: 700 12px 'JetBrains Mono', monospace; transition: transform .15s ease, box-shadow .15s ease; cursor: pointer; box-sizing: border-box; }
      .pm { position: relative; }
      .pm-alert::after { content: ""; position: absolute; inset: -7px; border-radius: 50%; border: 2px solid ${C.garnet}; animation: alertRing 1.6s ease-out infinite; }
      .pm-alert.pm-off { background: ${C.garnet}; color: #fff; border-color: #fff; }
      @keyframes alertRing { 0% { transform: scale(0.7); opacity: 1; } 100% { transform: scale(1.5); opacity: 0; } }
      .pm-on { background: ${C.gold}; color: #231506; border: 2px solid rgba(255,255,255,0.9); box-shadow: 0 2px 10px rgba(0,0,0,0.55); }
      .pm-off { background: #6b6b6b; border: 1.5px solid rgba(255,255,255,0.45); }
      .pm:hover { transform: scale(1.18); }
      .pm-sel { background: ${C.garnet}; color: #fff; border: 2px solid #fff; animation: ringPulse 1.8s ease-out infinite; }
      @keyframes ringPulse { 0% { box-shadow: 0 0 0 0 rgba(198,41,61,0.6); } 100% { box-shadow: 0 0 0 14px rgba(198,41,61,0); } }
      .hm { width: 100%; height: 100%; border-radius: 50%; background: #3B82C4; border: 1.5px solid #fff; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 6px rgba(0,0,0,0.5); box-sizing: border-box; }
      .leaflet-bar { border: 1px solid ${C.line} !important; border-radius: 12px !important; overflow: hidden; box-shadow: 0 2px 10px rgba(0,0,0,0.5) !important; }
      .leaflet-bar a { background: rgba(20,16,13,0.88) !important; color: ${C.paper} !important; border-bottom: 1px solid ${C.line} !important; width: 34px !important; height: 34px !important; line-height: 34px !important; }
      .leaflet-bar a:hover { background: ${C.surfaceRaised} !important; }
      .mainga-tip.leaflet-tooltip { background: ${C.surface}; color: ${C.paper}; border: 1px solid ${C.line}; border-radius: 10px; padding: 6px 10px; font-size: 12px; line-height: 1.35; box-shadow: 0 4px 14px rgba(0,0,0,0.5); }
      .mainga-tip.leaflet-tooltip-top:before { border-top-color: ${C.line}; }
      .leaflet-control-attribution { background: rgba(20,16,13,0.75) !important; color: ${C.faint} !important; font-size: 10px !important; }
      .leaflet-control-attribution a { color: ${C.muted} !important; }
      .leaflet-container { background: #1a1a1a; font-family: 'Inter', sans-serif; }
      ::selection { background: ${C.garnet}; color: #fff; }
      input:focus, select:focus, textarea:focus { box-shadow: 0 0 0 3px ${C.garnetSoft}; border-color: ${C.garnet}; }
    `}</style>
  );

  const renderAuthForm = (message) => {
    const isSignup = authMode === "registar";
    const isRecover = authMode === "recuperar";
    const title = isRecover
      ? "Recupere o acesso à sua conta."
      : isSignup
        ? "Crie a sua conta em segundos."
        : (message || t(lang, "auth_login_title"));

    return (
      <div className="fadeUp max-w-sm mx-auto px-2 py-10">
        <div className="rounded-2xl overflow-hidden" style={{ background: C.surface, border: `1px solid ${C.line}`, boxShadow: "0 8px 30px rgba(0,0,0,0.45)" }}>
          <div className="relative" style={{ height: 100 }}>
            <img src={HERO_PHOTOS[0].url} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ filter: "blur(3px) brightness(0.55)" }} />
            <div className="absolute inset-0" style={{ background: "linear-gradient(to bottom, rgba(20,16,13,0.25), rgba(20,16,13,0.96))" }} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <BrandLogo size={72} style={{ margin: "0 auto 8px" }} />
              <span className="text-2xl font-extrabold tracking-tight" style={{ fontFamily: "'Bricolage Grotesque', sans-serif", color: C.paper }}>
                Mainga <AngolaFlag />
              </span>
              <div className="mt-1.5"><PulseLine w={100} /></div>
            </div>
          </div>

          <form
            className="px-6 py-7"
            onSubmit={(e) => { e.preventDefault(); if (!authLoading) submitAuth(); }}
          >
            <p className="text-sm mb-6 text-center" style={{ color: C.muted }}>{title}</p>

            {!isRecover && (
              <div className="flex gap-2 mb-5 justify-center">
                {[["entrar", t(lang, "auth_signin")], ["registar", t(lang, "auth_signup")]].map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => { setAuthMode(mode); setAuthError(""); setAuthInfo(""); }}
                    className="px-4 py-1.5 rounded-full text-sm font-semibold"
                    style={{
                      background: authMode === mode ? C.garnetSoft : "transparent",
                      color: authMode === mode ? C.garnet : C.muted,
                      border: `1px solid ${authMode === mode ? C.garnet : C.line}`,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <Field label={t(lang, "auth_email_label")}>
              <input
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
                style={inputStyle}
                placeholder="oseu@email.com"
              />
            </Field>

            {!isRecover && (
              <Field label="Senha">
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete={isSignup ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={inputClass}
                    style={{ ...inputStyle, paddingRight: 42 }}
                    placeholder={isSignup ? "Mínimo 6 caracteres" : "A sua senha"}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? "Esconder senha" : "Mostrar senha"}
                    className="absolute right-3 top-1/2 -translate-y-1/2"
                    style={{ color: C.faint }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
            )}

            {authMode === "entrar" && (
              <div className="text-right -mt-2 mb-4">
                <button
                  type="button"
                  onClick={() => { setAuthMode("recuperar"); setAuthError(""); setAuthInfo(""); }}
                  className="text-xs font-semibold"
                  style={{ color: C.gold }}
                >
                  Esqueci a senha
                </button>
              </div>
            )}

            {authError && <p className="text-xs mb-3" style={{ color: C.garnet }}>{authError}</p>}
            {authInfo && <p className="text-xs mb-3" style={{ color: C.green }}>{authInfo}</p>}

            <Btn full type="submit" disabled={authLoading || !email || (!isRecover && !password)}>
              {authLoading
                ? t(lang, "auth_sending")
                : isRecover
                  ? "Enviar link de recuperação"
                  : isSignup
                    ? t(lang, "auth_signup")
                    : t(lang, "auth_signin")}
            </Btn>

            {isRecover && (
              <button
                type="button"
                onClick={() => { setAuthMode("entrar"); setAuthError(""); setAuthInfo(""); }}
                className="w-full text-xs mt-4"
                style={{ color: C.faint }}
              >
                ← Voltar a entrar
              </button>
            )}
          </form>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full min-h-full" style={{ background: C.bg, fontFamily: "'Inter', sans-serif", color: C.paper }}>
      {sharedStyle}

      <div
        className="fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center"
        style={{
          background: C.bg,
          opacity: (showSplash || checkingSession) ? 1 : 0,
          pointerEvents: (showSplash || checkingSession) ? "auto" : "none",
          transition: "opacity 0.6s ease",
        }}
      >
        <BrandLogo size={96} style={{ marginBottom: 12 }} />
        <span
          className="text-3xl font-extrabold tracking-tight mb-3"
          style={{ fontFamily: "'Bricolage Grotesque', sans-serif", color: C.garnet }}
        >
          Mainga <AngolaFlag />
        </span>
        <div className="mt-2"><PulseLine w={140} /></div>
      </div>

      {showIntro && <StoryIntro lang={lang} onDone={finishIntro} canSkip={returningVisitor} />}

      {updateReady && (
        <div className="fixed top-0 inset-x-0 z-[70] flex items-center justify-center gap-3 px-4 py-2.5 text-sm" style={{ background: C.garnet, color: "#fff" }}>
          <span>Há uma versão nova da Mainga.</span>
          <button onClick={() => window.location.reload()} className="font-bold underline">Atualizar agora</button>
        </div>
      )}

      <header className="sticky top-0 z-20 backdrop-blur" style={{ background: "rgba(20,16,13,0.92)", borderBottom: `1px solid ${C.line}` }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button onClick={() => setView("feed")} className="flex items-center gap-2 text-xl font-extrabold tracking-tight" style={{ fontFamily: "'Bricolage Grotesque', sans-serif", color: C.garnet }}>
              <BrandLogo size={34} />Mainga <AngolaFlag height="0.95rem" />
            </button>
          </div>
          <nav className="flex items-center gap-1 overflow-x-auto">
            {NAV_ITEMS(lang).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setView(id)}
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors"
                style={{ background: view === id ? C.garnetSoft : "transparent", color: view === id ? C.garnet : C.muted }}
              >
                <Icon size={14} />
                <span>{label}</span>
              </button>
            ))}
            {session ? (
              <div className="flex items-center gap-2 ml-1">
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold uppercase"
                  style={{ background: C.garnetSoft, color: C.garnet }}
                  title={session.user?.email || ""}
                  aria-hidden="true"
                >
                  {(session.user?.email || "?").charAt(0)}
                </span>
                <button onClick={logout} className="text-xs font-semibold" style={{ color: C.muted }}>
                  {t(lang, "nav_logout")}
                </button>
              </div>
            ) : (
              <button
                onClick={() => { setAuthReason(""); setView("entrar"); }}
                className="ml-1 px-3.5 py-1.5 rounded-full text-sm font-bold whitespace-nowrap"
                style={{ background: view === "entrar" ? C.garnet : "transparent", color: view === "entrar" ? "#fff" : C.garnet, border: `1.5px solid ${C.garnet}` }}
              >
                {t(lang, "nav_login")}
              </button>
            )}
            <div className="flex items-center gap-0.5 ml-1 pl-2" style={{ borderLeft: `1px solid ${C.line}` }}>
              <button
                onClick={() => setLang("pt")}
                className="text-xs px-1.5 py-1 rounded font-bold"
                style={{ color: lang === "pt" ? C.paper : C.faint }}
              >
                PT
              </button>
              <button
                onClick={() => setLang("en")}
                className="text-xs px-1.5 py-1 rounded font-bold"
                style={{ color: lang === "en" ? C.paper : C.faint }}
              >
                EN
              </button>
            </div>
          </nav>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 pb-28 sm:py-12">
        {loading ? (
          <div className="py-24 flex flex-col items-center gap-3" style={{ color: C.muted }}>
            <div style={{ animation: "pulseDot 1.2s ease-in-out infinite" }}>
              <PulseLine w={80} />
            </div>
            <span className="text-sm">{t(lang, "loading")}</span>
          </div>
        ) : (
          <>
            {view === "feed" && (
              <Feed
                requests={requests}
                donors={donors}
                stats={stats}
                currentUserId={session?.user?.id}
                myBloodType={myDonor?.bloodType}
                verifiedRequesters={verifiedRequesters}
                institutions={institutionsPublic}
                onCloseRequest={closeRequest}
                onReportRequest={reportRequest}
                goPublicar={() => { chooseRole("pesquisador"); }}
                goDoar={() => { chooseRole("doador"); }}
                goProcurar={() => setView("procurar")}
                goInstituicao={() => setView("instituicao")}
                loading={loading}
                myName={myDonor?.name}
                mySex={myDonor?.sex}
                hasProfile={!!myDonor}
                thanks={thanks}
                thanksReady={thanksReady}
                loggedIn={!!session}
                onRequireLogin={() => requireLogin("Entre para deixar a sua mensagem. Assim evitamos mensagens falsas.")}
                onSubmitThanks={addThanks}
                lastUpdated={lastUpdated}
                refreshing={refreshing}
                onRefresh={refreshFeed}
                installSlot={showInstall ? <InstallCard canPrompt={!!installEvent} isIOS={isIOS} onInstall={doInstall} onDismiss={dismissInstall} /> : null}
                lang={lang}
              />
            )}
            {view === "procurar" && <Procurar donors={donors} requests={requests} onReveal={revealContact} loggedIn={!!session} lang={lang} />}
            {view === "entrar" && renderAuthForm(authReason || "Entre com o seu email para continuar.")}
            {view === "redefinir" && (
              session
                ? <ResetPassword onSave={saveNewPassword} />
                : renderAuthForm("Entre para definir uma nova senha.")
            )}
            {view === "instituicao" && (
              session
                ? <Instituicao myInstitution={myInstitution} donors={donors} onApply={applyInstitution} onResubmit={resubmitInstitution} onReveal={revealContact} onGoPublicar={() => setView("publicar")} />
                : renderAuthForm("Entre com o seu email para candidatar a sua instituição.")
            )}
            {view === "registar" && (
              session
                ? <Registar onSubmit={addDonor} existing={myDonor} onDelete={deleteDonor} onEnablePush={enablePushNotifications} onGoFeed={() => setView("feed")} onGoCard={() => { setView("feed"); setTimeout(() => document.getElementById("cartao")?.scrollIntoView({ behavior: "smooth" }), 250); }} showToast={showToast} institutions={institutionsPublic} />
                : renderAuthForm("Entre com o seu email para se registar como doador.")
            )}
            {view === "publicar" && (
              session
                ? <Publicar donors={donors} onSubmit={addRequest} onDone={() => setView("feed")} showToast={showToast} verifiedName={verifiedRequesters[session?.user?.id]} onGoInstituicao={() => setView("instituicao")} />
                : renderAuthForm("Entre com o seu email para publicar um pedido.")
            )}
            {view === "admin" && session && isAdmin && (
              <Admin
                institutions={institutionsVisible}
                thanks={thanks}
                onApproveThanks={approveThanks}
                onDeleteThanks={deleteThanks}
                onSetInstitutionStatus={setInstitutionStatus}
                isAdmin={isAdmin}
                donors={donors}
                requests={requests}
                verifiedRequesters={verifiedRequesters}
                onDeleteDonor={deleteDonor}
                onDeleteRequest={deleteRequestAdmin}
                onApproveRequest={approveRequest}
                onAddVerifiedRequester={addVerifiedRequester}
              />
            )}
            {(view === "sobre" || view === "privacidade" || view === "termos") && (
              <Legal page={view} onNavigate={setView} />
            )}
          </>
        )}
      </main>

      <footer className="max-w-5xl mx-auto px-4 sm:px-6 pt-10 pb-28 sm:pb-12 text-xs" style={{ color: C.faint, borderTop: `1px solid ${C.line}` }}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-8 mb-8">
          <div className="col-span-2 sm:col-span-1">
            <div className="flex items-center gap-2 text-lg font-extrabold mb-2" style={{ fontFamily: "'Bricolage Grotesque', sans-serif", color: C.garnet }}>
              <BrandLogo size={30} />Mainga <AngolaFlag height="0.9rem" />
            </div>
            <p style={{ color: C.muted }}>Ligamos quem precisa de sangue a quem pode doar. Gratuito, sempre.</p>
          </div>
          <div>
            <div className="font-bold uppercase tracking-wide mb-2" style={{ color: C.paper, fontFamily: "'JetBrains Mono', monospace" }}>Plataforma</div>
            <button onClick={() => setView("procurar")} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>Procurar doadores</button>
            <button onClick={() => chooseRole("pesquisador")} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>Pedir sangue</button>
            <button onClick={() => chooseRole("doador")} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>Ser doador</button>
            <button onClick={() => setView("instituicao")} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>Para instituições</button>
          </div>
          <div>
            <div className="font-bold uppercase tracking-wide mb-2" style={{ color: C.paper, fontFamily: "'JetBrains Mono', monospace" }}>Mainga</div>
            <button onClick={() => setView("sobre")} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>{t(lang, "footer_about")}</button>
            <button onClick={() => setShowIntro(true)} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>A nossa história</button>
            <button onClick={() => { setView("feed"); setTimeout(() => document.getElementById("faq")?.scrollIntoView({ behavior: "smooth" }), 150); }} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>Dúvidas frequentes</button>
            <a href="https://wa.me/244950883825" target="_blank" rel="noopener noreferrer" className="block py-1 text-left hover:underline" style={{ color: C.muted }}>Fale connosco: WhatsApp</a>
            <a href="https://www.instagram.com/mainga.ao" target="_blank" rel="noopener noreferrer" className="block py-1 text-left hover:underline" style={{ color: C.muted }}>Instagram @mainga.ao</a>
            <button onClick={() => setView("privacidade")} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>{t(lang, "footer_privacy")}</button>
            <button onClick={() => setView("termos")} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>{t(lang, "footer_terms")}</button>
            {session && isAdmin && (
              <button onClick={() => setView("admin")} className="block py-1 text-left hover:underline" style={{ color: C.muted }}>{t(lang, "footer_admin")}</button>
            )}
          </div>
        </div>
        <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 16 }}>{t(lang, "footer_text")}</div>
      </footer>

      {!showIntro && !["publicar", "entrar", "admin"].includes(view) && (
        <button
          onClick={() => { buzz(); chooseRole("pesquisador"); }}
          className="fixed right-4 bottom-20 sm:bottom-6 z-30 inline-flex items-center gap-2 pl-4 pr-5 py-3 rounded-full font-bold text-sm transition-transform active:scale-95 hover:scale-[1.03]"
          style={{ background: C.garnet, color: "#fff", boxShadow: "0 6px 22px rgba(198,41,61,0.55)" }}
          aria-label="Preciso de sangue: publicar um pedido urgente"
        >
          <Siren size={18} /> Preciso de sangue
        </button>
      )}

      <nav
        className="sm:hidden fixed bottom-0 inset-x-0 z-30 grid grid-cols-5 backdrop-blur"
        style={{ background: "rgba(20,16,13,0.96)", borderTop: `1px solid ${C.line}`, paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Navegação principal"
      >
        {NAV_ITEMS(lang).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setView(id)}
            className="flex flex-col items-center gap-0.5 py-2.5 text-[10.5px] font-semibold"
            style={{ color: view === id ? C.garnet : C.muted }}
          >
            <Icon size={19} strokeWidth={view === id ? 2.6 : 2} />
            {label}
          </button>
        ))}
      </nav>

      {toast && (
        <div
          className="fixed bottom-24 sm:bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-3 rounded-lg text-sm font-medium shadow-lg fadeUp flex items-center gap-2 max-w-[90vw]"
          style={{ background: C.surfaceRaised, border: `1px solid ${C.line}`, color: C.paper }}
        >
          {toast.tone === "garnet" ? (
            <ShieldAlert size={15} color={C.garnet} />
          ) : (
            <Check size={15} color={toast.tone === "gold" ? C.gold : C.green} />
          )}
          {toast.msg}
        </div>
      )}
    </div>
  );
}

const NAV_ITEMS = (lang) => [
  ["feed", lang === "en" ? "Home" : "Início", Home],
  ["procurar", lang === "en" ? "Find donors" : "Procurar", Search],
  ["registar", lang === "en" ? "Donate" : "Doar", Droplet],
  ["publicar", lang === "en" ? "Request" : "Pedir", Siren],
  ["instituicao", lang === "en" ? "Institutions" : "Instituições", Building2],
];

/* ---------- foto com fallback (se a imagem não carregar, fica um gradiente em vez de um buraco) ---------- */
function Photo({ src, alt = "", className = "", style = {} }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <div className={className} style={{ ...style, background: `linear-gradient(135deg, ${C.garnetDeep}, ${C.surfaceRaised})` }} />;
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className={className} style={style} />;
}

/* ---------- TEXTO DE ENTRADA ---------- */
const STORY = {
  pt: {
    kicker: "Antes de entrar",
    notice: "Nós não lucramos com sangue.",
    strong: [0, 4, 5, 7],
    paragraphs: [
      "«Alguém tem sangue?»",
      "Todos os dias, em algum hospital de Angola, há uma família a fazer esta pergunta, com a voz a tremer. Liga ao irmão, ao primo, ao vizinho. Os minutos passam. Lá dentro, alguém que amam está à espera.",
      "Há mães que ouviram «venha depressa» e já não chegaram. Há filhos que cresceram a olhar para uma fotografia.",
      "Não faltou amor. Não faltaram pessoas boas. O sangue existia, a poucos quilómetros dali, em alguém saudável que teria doado sem pensar duas vezes. Só que ninguém sabia.",
      "Foi por isso que nasceu a Mainga: para que quem precisa e quem pode doar se encontrem a tempo.",
      "Nós não lucramos com sangue. Não cobramos aos doadores, nem às famílias, e não vendemos sangue nem contactos. Fazemos isto por quem já perdemos e por quem ainda podemos salvar.",
      "Se puder doar, doe. Se precisar, não está sozinho. Se hoje não puder fazer nenhuma das duas, partilhe um pedido: também isso salva.",
      "Que nenhuma família volte a perder alguém por falta de um doador a tempo.",
    ],
    button: "Avançar",
    sign: "Mainga · Doar sangue em Angola",
  },
  en: {
    kicker: "Before you enter",
    notice: "We do not profit from blood.",
    strong: [0, 4, 5, 7],
    paragraphs: [
      "“Does anyone have blood?”",
      "Every day, in some hospital in Angola, a family is asking this question with a trembling voice. They call a brother, a cousin, a neighbour. Minutes pass. Inside, someone they love is waiting.",
      "Some mothers heard “come quickly” and did not arrive in time. Some children grew up looking at a photograph.",
      "It was not a lack of love. It was not a lack of good people. The blood existed, a few kilometres away, in a healthy person who would have given it without a second thought. But nobody knew.",
      "That is why Mainga was born: so that those who need blood and those who can give it find each other in time.",
      "We do not profit from blood. We do not charge donors or families, and we do not sell blood or contacts. We do this for those we have lost and for those we can still save.",
      "If you can donate, donate. If you need blood, you are not alone. If today you can do neither, share a request: that saves lives too.",
      "May no family ever again lose someone for lack of a donor in time.",
    ],
    button: "Continue",
    sign: "Mainga · Donate blood in Angola",
  },
};

function StoryIntro({ lang, onDone, canSkip }) {
  const story = STORY[lang === "en" ? "en" : "pt"];
  const total = story.paragraphs.length;
  const [shown, setShown] = useState(1);
  const [leaving, setLeaving] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    if (shown >= total + 1) return;
    // cada parágrafo tem tempo para ser lido; o botão só aparece depois do último
    const len = story.paragraphs[Math.min(shown, total) - 1]?.length || 80;
    const t = setTimeout(() => setShown((n) => n + 1), Math.min(2800, 700 + len * 9));
    return () => clearTimeout(t);
  }, [shown, total, story]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [shown]);

  const ready = shown >= total + 1;
  const go = () => {
    setLeaving(true);
    setTimeout(onDone, 600);
  };

  return (
    <div
      className="fixed inset-0 z-[60] overflow-y-auto"
      style={{ background: "#0C0907", opacity: leaving ? 0 : 1, transition: "opacity .6s ease" }}
      role="dialog"
      aria-modal="true"
    >
      <Photo
        src={HERO_PHOTOS[1].url}
        className="fixed inset-0 w-full h-full object-cover"
        style={{ filter: "blur(2px) brightness(0.28) saturate(0.8)" }}
      />
      <div className="fixed inset-0" style={{ background: "radial-gradient(ellipse at 50% 30%, rgba(143,31,44,0.22), rgba(12,9,7,0.92) 70%)" }} />

      <div className="relative min-h-full flex flex-col items-center px-6 py-12 sm:py-16">
        <div className="w-full max-w-xl my-auto">
          <div className="text-center mb-8">
            <span className="text-xs uppercase tracking-[0.25em] block mb-3" style={{ color: C.gold, fontFamily: "'JetBrains Mono', monospace" }}>
              {story.kicker}
            </span>
            <BrandLogo size={84} style={{ margin: "0 auto 10px" }} />
            <span className="text-3xl font-extrabold tracking-tight" style={{ fontFamily: "'Bricolage Grotesque', sans-serif", color: C.garnet }}>
              Mainga <AngolaFlag />
            </span>
            <div className="flex justify-center mt-3"><PulseLine w={120} /></div>
            <div className="inline-block mt-4 px-4 py-1.5 rounded-full text-xs font-bold" style={{ border: `1px solid ${C.gold}`, color: C.gold, background: C.goldSoft }}>{story.notice}</div>
          </div>

          <div className="space-y-6 text-center">
            {story.paragraphs.slice(0, shown).map((text, i) => {
              const strong = story.strong.includes(i);
              return (
                <p
                  key={i}
                  className="leading-relaxed fadeUp"
                  style={{
                    fontFamily: strong ? "'Bricolage Grotesque', sans-serif" : "'Inter', sans-serif",
                    fontSize: strong ? "1.3rem" : "1.08rem",
                    fontWeight: strong ? 600 : 400,
                    color: strong ? C.paper : "rgba(245,237,228,0.85)",
                    animationDuration: ".7s",
                  }}
                >
                  {text}
                </p>
              );
            })}
          </div>

          {!ready && (
            <div className="mt-8 text-center flex items-center justify-center gap-5">
              <button onClick={() => setShown(total + 1)} className="text-xs underline" style={{ color: C.faint }}>
                {lang === "en" ? "Show all" : "Mostrar tudo"}
              </button>
              {canSkip && (
                <button onClick={go} className="text-xs underline" style={{ color: C.faint }}>
                  {lang === "en" ? "Skip (I have read it)" : "Saltar (já li)"}
                </button>
              )}
            </div>
          )}

          <div className="mt-10 text-center" style={{ display: ready ? "block" : "none" }}>
            <button
              onClick={go}
              disabled={!ready}
              className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full font-bold text-base transition-transform active:scale-[0.97]"
              style={{ background: C.garnet, color: "#fff", boxShadow: `0 0 0 6px ${C.garnetSoft}` }}
            >
              {story.button} <ArrowRight size={18} />
            </button>
            <p className="text-xs mt-5" style={{ color: C.faint }}>{story.sign}</p>
          </div>
          <div ref={bottomRef} />
        </div>
      </div>
    </div>
  );
}

/* ---------- FEED ---------- */
const HERO_PHOTOS = [
  { url: "https://images.unsplash.com/photo-1514416205405-075ab2f15964?w=900&q=70&auto=format&fit=crop", caption: "Cuidado médico, todos os dias" },
  { url: "https://images.unsplash.com/photo-1536064479547-7ee40b74b807?w=900&q=70&auto=format&fit=crop", caption: "Cada doação começa com uma decisão simples" },
  { url: "https://images.unsplash.com/photo-1678695972687-033fa0bdbac9?w=900&q=70&auto=format&fit=crop", caption: "Profissionais de saúde ao seu lado" },
  { url: "https://images.unsplash.com/photo-1605602517387-ec78b947335e?w=900&q=70&auto=format&fit=crop", caption: "Um gesto que liga pessoas" },
  { url: "https://images.unsplash.com/photo-1590611936760-eeb9bc598548?w=900&q=70&auto=format&fit=crop", caption: "O momento da doação" },
  { url: "https://images.unsplash.com/photo-1691139601099-932c01ec198b?w=900&q=70&auto=format&fit=crop", caption: "Uma equipa pronta para ajudar" },
  { url: "https://images.unsplash.com/photo-1676286051346-ce6773753c72?w=900&q=70&auto=format&fit=crop", caption: "Cuidado que começa desde cedo" },
  { url: "https://images.unsplash.com/photo-1643297654416-05795d62e39c?w=900&q=70&auto=format&fit=crop", caption: "Dedicados à sua saúde" },
  { url: "https://images.unsplash.com/photo-1666887360921-85952a86894f?w=900&q=70&auto=format&fit=crop", caption: "Ao seu lado, sempre" },
  { url: "https://images.unsplash.com/photo-1672655412906-8e10ba6ee373?w=900&q=70&auto=format&fit=crop", caption: "Compromisso com quem cuida" },
  { url: "https://images.unsplash.com/photo-1576669801945-7a346954da5a?w=900&q=70&auto=format&fit=crop", caption: "Uma conversa, uma vida ajudada" },
];

function VerifiedSeal({ name, compact }) {
  return (
    <span
      title={name ? `Instituição verificada pela Mainga: ${name}` : "Instituição verificada pela Mainga"}
      className="inline-flex items-center gap-1 rounded-full font-bold"
      style={{
        background: C.greenSoft,
        color: C.green,
        border: `1px solid ${C.green}`,
        padding: compact ? "1px 8px" : "2px 10px",
        fontSize: compact ? 11 : 12,
      }}
    >
      <ShieldCheck size={compact ? 12 : 14} strokeWidth={2.6} /> Verificado
    </span>
  );
}

function HeroSection({ stats, lang, goPublicar, goDoar }) {
  const slides = HERO_PHOTOS.slice(0, 6);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setIndex((i) => (i + 1) % slides.length), 5000);
    return () => clearInterval(t);
  }, [slides.length]);

  return (
    <section className="relative rounded-2xl overflow-hidden mb-6" style={{ minHeight: 440, background: C.surface, border: `1px solid ${C.line}`, boxShadow: "0 8px 30px rgba(0,0,0,0.45)" }}>
      {slides.map((photo, i) => (
        <Photo
          key={photo.url}
          src={photo.url}
          className="absolute inset-0 w-full h-full object-cover"
          style={{ opacity: i === index ? 1 : 0, transition: "opacity 1.2s ease", transform: i === index ? "scale(1.04)" : "scale(1)", transitionProperty: "opacity, transform", transitionDuration: "1.2s, 6s" }}
        />
      ))}
      <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(20,16,13,0.97) 8%, rgba(20,16,13,0.55) 55%, rgba(20,16,13,0.25))" }} />

      <div className="relative flex flex-col justify-end h-full p-5 sm:p-10" style={{ minHeight: 440 }}>
        <div className="flex items-center gap-2 mb-3" style={{ color: C.gold }}>
          <Activity size={16} />
          {stats.openRequests > 0 ? (
            <span className="text-xs font-bold uppercase tracking-widest" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
              {stats.openRequests} pedido{stats.openRequests > 1 ? "s" : ""} de sangue em aberto agora
            </span>
          ) : (
            <span className="text-xs italic">{t(lang, "hero_eyebrow_default")}</span>
          )}
        </div>
        <h1 className="text-4xl sm:text-5xl font-extrabold leading-[1.05] mb-3 max-w-2xl" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
          {t(lang, "hero_title_1")} <span style={{ color: C.garnet }}>{t(lang, "hero_title_2")}</span>
        </h1>
        <p className="text-sm sm:text-base max-w-xl mb-6" style={{ color: "rgba(245,237,228,0.85)" }}>
          {t(lang, "hero_stat_note")} <strong style={{ color: C.paper }}>360 {lang === "en" ? "thousand voluntary blood donors" : "mil doadores voluntários de sangue"}</strong>, {t(lang, "hero_stat_note_end")}
        </p>

        <div className="flex flex-col sm:flex-row gap-3 max-w-xl">
          <button
            onClick={goDoar}
            className="flex-1 inline-flex items-center justify-center gap-2.5 px-6 py-4 rounded-xl font-bold text-base transition-transform active:scale-[0.98]"
            style={{ background: C.garnet, color: "#fff", boxShadow: "0 6px 20px rgba(198,41,61,0.4)" }}
          >
            <Droplet size={20} fill="#fff" /> {lang === "en" ? "I want to donate" : "Quero doar sangue"}
          </button>
          <button
            onClick={goPublicar}
            className="flex-1 inline-flex items-center justify-center gap-2.5 px-6 py-4 rounded-xl font-bold text-base transition-transform active:scale-[0.98]"
            style={{ background: C.gold, color: "#231506" }}
          >
            <Siren size={20} /> {lang === "en" ? "I need blood" : "Preciso de sangue"}
          </button>
        </div>
        <a href="#pedidos" className="text-xs font-semibold mt-4 inline-flex items-center gap-1" style={{ color: C.muted }}>
          {lang === "en" ? "See urgent requests" : "Ver pedidos urgentes agora"} <ArrowRight size={12} />
        </a>
      </div>
    </section>
  );
}

const HOW_STEPS = [
  { icon: UserCheck, photo: 4 },
  { icon: Radio, photo: 5 },
  { icon: Heart, photo: 3 },
];

function SectionTitle({ kicker, title, children }) {
  return (
    <div className="mb-4">
      {kicker && (
        <div className="text-xs font-bold uppercase tracking-widest mb-1.5" style={{ color: C.gold, fontFamily: "'JetBrains Mono', monospace" }}>{kicker}</div>
      )}
      <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{title}</h2>
      {children && <p className="text-sm mt-1.5 max-w-xl" style={{ color: C.muted }}>{children}</p>}
    </div>
  );
}

const ELIGIBILITY_QUESTIONS = [
  { q: "Tem entre 18 e 69 anos?", ok: true, note: "Em Angola só se doa sangue entre os 18 e os 69 anos." },
  { q: "Pesa pelo menos 50 kg?", ok: true, note: "Abaixo de um peso mínimo a doação pode fazer mal. A equipa de saúde confirma com uma pesagem." },
  { q: "Sente-se bem hoje, sem febre, gripe ou infeção?", ok: true, note: "Se está doente, espere até estar totalmente recuperado." },
  { q: "Comeu e dormiu bem nas últimas horas?", ok: true, note: "Coma algo leve e beba água antes de doar, e descanse bem. Não é razão para nunca doar, só para adiar para hoje não." },
  { q: "Doou sangue nos últimos 3 meses (homens) ou 4 meses (mulheres)?", ok: false, note: "É preciso respeitar o intervalo entre doações para o seu corpo recuperar." },
  { q: "Fez tatuagem, piercing ou acupunctura nos últimos 6 meses?", ok: false, note: "Costuma ser preciso esperar alguns meses. A equipa de saúde diz-lhe quanto." },
  { q: "Está grávida, a amamentar, ou a tomar antibióticos neste momento?", ok: false, note: "Nestes casos deve esperar. Fale com a equipa de saúde." },
];

function EligibilityCheck({ onRegister }) {
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState([]);
  const total = ELIGIBILITY_QUESTIONS.length;
  const done = i >= total;
  const answer = (yes) => { buzz(); setAnswers((a) => [...a, yes]); setI((n) => n + 1); };
  const back = () => { setAnswers((a) => a.slice(0, -1)); setI((n) => Math.max(0, n - 1)); };
  const reset = () => { setAnswers([]); setI(0); };
  const flagged = ELIGIBILITY_QUESTIONS.filter((item, idx) => answers[idx] !== undefined && answers[idx] !== item.ok);

  return (
    <div className="rounded-2xl p-5 sm:p-6" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
      {!done ? (
        <div key={i} className="fadeUp">
          <div className="flex items-center justify-between text-xs mb-2" style={{ color: C.muted }}>
            <span className="font-semibold" style={{ color: C.paper }}>Pergunta {i + 1} de {total}</span>
            {i > 0 && <button onClick={back} className="underline">Voltar</button>}
          </div>
          <div className="flex gap-1.5 mb-5">
            {ELIGIBILITY_QUESTIONS.map((_, idx) => (
              <div key={idx} className="h-1.5 flex-1 rounded-full" style={{ background: idx <= i ? C.garnet : C.line, transition: "background .3s" }} />
            ))}
          </div>
          <p className="text-lg font-bold mb-5" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{ELIGIBILITY_QUESTIONS[i].q}</p>
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => answer(true)} className="py-3.5 rounded-xl font-bold text-base active:scale-[0.97] transition-transform" style={{ background: C.surfaceRaised, border: `1.5px solid ${C.line}`, color: C.paper }}>Sim</button>
            <button onClick={() => answer(false)} className="py-3.5 rounded-xl font-bold text-base active:scale-[0.97] transition-transform" style={{ background: C.surfaceRaised, border: `1.5px solid ${C.line}`, color: C.paper }}>Não</button>
          </div>
        </div>
      ) : flagged.length === 0 ? (
        <div className="fadeUp text-center py-2">
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-3" style={{ background: C.greenSoft, border: `1px solid ${C.green}` }}>
            <Check size={30} color={C.green} />
          </div>
          <p className="text-xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Parece que pode doar.</p>
          <p className="text-sm mb-5" style={{ color: C.muted }}>
            Uma doação pode ajudar até 3 pessoas. A equipa de saúde faz uma triagem rápida no local e confirma.
          </p>
          <div className="flex gap-2 justify-center flex-wrap">
            <Btn icon={Droplet} onClick={onRegister}>Registar-me como doador</Btn>
            <Btn variant="ghost" onClick={reset}>Refazer</Btn>
          </div>
        </div>
      ) : (
        <div className="fadeUp">
          <p className="text-xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Hoje talvez não seja o dia.</p>
          <p className="text-sm mb-4" style={{ color: C.muted }}>Isto não é para sempre: veja o que convém esperar ou confirmar.</p>
          <ul className="space-y-2.5 mb-5">
            {flagged.map((f) => (
              <li key={f.q} className="rounded-xl p-3 text-sm" style={{ background: C.goldSoft, color: C.paper }}>
                <div className="font-semibold mb-0.5" style={{ color: C.gold }}>{f.q}</div>
                <div className="text-xs" style={{ color: C.muted }}>{f.note}</div>
              </li>
            ))}
          </ul>
          <div className="flex gap-2 flex-wrap">
            <Btn variant="ghost" onClick={reset}>Refazer</Btn>
            <Btn icon={Droplet} onClick={onRegister}>Registar-me para mais tarde</Btn>
          </div>
        </div>
      )}
      <p className="text-[11px] mt-4" style={{ color: C.faint }}>Guia rápido, não substitui a avaliação da equipa de saúde, que decide sempre.</p>
    </div>
  );
}

/* ---------- CARTÃO DE DOADOR (imagem para partilhar) ---------- */
function roundRectPath(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawDonorCard(canvas, { name, type, mode, flag }) {
  const W = 1080, H = 1350;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  const DISPLAY = "'Bricolage Grotesque', 'Inter', sans-serif";

  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#2A1210");
  bg.addColorStop(1, "#14100D");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  const glow = g.createRadialGradient(W / 2, 600, 40, W / 2, 600, 640);
  glow.addColorStop(0, "rgba(198,41,61,0.50)");
  glow.addColorStop(1, "rgba(198,41,61,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  roundRectPath(g, 40, 40, W - 80, H - 80, 36);
  g.strokeStyle = "rgba(245,237,228,0.18)";
  g.lineWidth = 3;
  g.stroke();

  // topo: nome da plataforma + bandeira
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.font = `800 66px ${DISPLAY}`;
  g.fillStyle = C.garnet;
  const wordW = g.measureText("Mainga").width;
  const startX = (W - (wordW + 24 + 96)) / 2;
  g.fillText("Mainga", startX, 150);
  if (flag) {
    g.save();
    roundRectPath(g, startX + wordW + 24, 100, 96, 64, 8);
    g.clip();
    g.drawImage(flag, startX + wordW + 24, 100, 96, 64);
    g.restore();
  }

  g.textAlign = "center";
  g.fillStyle = C.gold;
  g.font = `700 34px ${DISPLAY}`;
  try { g.letterSpacing = "5px"; } catch { /* sem problema */ }
  g.fillText(mode === "doei" ? "ACABEI DE DOAR SANGUE" : "DOADOR DE SANGUE VOLUNTÁRIO", W / 2, 262);
  try { g.letterSpacing = "0px"; } catch { /* sem problema */ }

  // círculo do grupo sanguíneo
  const cx = W / 2, cy = 590;
  g.beginPath();
  g.arc(cx, cy, 262, 0, Math.PI * 2);
  g.strokeStyle = "rgba(198,41,61,0.35)";
  g.lineWidth = 6;
  g.stroke();
  const disc = g.createRadialGradient(cx - 70, cy - 90, 20, cx, cy, 235);
  disc.addColorStop(0, "#E04A5C");
  disc.addColorStop(1, "#8F1F2C");
  g.beginPath();
  g.arc(cx, cy, 235, 0, Math.PI * 2);
  g.fillStyle = disc;
  g.fill();
  g.fillStyle = "#fff";
  g.font = `800 220px ${DISPLAY}`;
  g.fillText(type || "O+", cx, cy + 76);

  // nome, a caber na largura
  const shown = (name || "O seu nome").trim().toUpperCase();
  let size = 100;
  g.fillStyle = C.paper;
  do {
    g.font = `800 ${size}px ${DISPLAY}`;
    size -= 4;
  } while (g.measureText(shown).width > 860 && size > 36);
  g.fillText(shown, W / 2, 980);

  g.fillStyle = "rgba(245,237,228,0.82)";
  g.font = `500 38px ${DISPLAY}`;
  g.fillText(mode === "doei" ? "Fiz a minha parte. E tu?" : "Uma doação pode ajudar até 3 pessoas.", W / 2, 1056);

  // linha de pulso
  g.beginPath();
  g.moveTo(W / 2 - 190, 1128);
  g.lineTo(W / 2 - 40, 1128);
  g.lineTo(W / 2 - 10, 1098);
  g.lineTo(W / 2 + 20, 1158);
  g.lineTo(W / 2 + 50, 1128);
  g.lineTo(W / 2 + 190, 1128);
  g.strokeStyle = C.garnet;
  g.lineWidth = 6;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.stroke();

  g.fillStyle = C.gold;
  g.font = `700 42px ${DISPLAY}`;
  g.fillText("Junte-se: doarmainga.com", W / 2, 1245);
}

function DonorCardMaker({ defaultName = "", defaultType = null }) {
  const canvasRef = useRef(null);
  const flagRef = useRef(null);
  const [name, setName] = useState(defaultName);
  const [type, setType] = useState(defaultType || "O+");
  const [mode, setMode] = useState("sou");
  const [flagReady, setFlagReady] = useState(false);

  useEffect(() => {
    const img = new Image();
    img.onload = () => { flagRef.current = img; setFlagReady(true); };
    img.src = "/flag-angola.jpg";
  }, []);

  useEffect(() => {
    if (defaultName && !name) setName(defaultName);
    if (defaultType) setType(defaultType);
    // só quando o registo muda
  }, [defaultName, defaultType]);

  useEffect(() => {
    const draw = () => canvasRef.current && drawDonorCard(canvasRef.current, { name, type, mode, flag: flagRef.current });
    draw();
    // redesenha quando o tipo de letra do site acabar de carregar
    try { document.fonts?.load("800 66px 'Bricolage Grotesque'").then(draw).catch(() => {}); } catch { /* sem problema */ }
  }, [name, type, mode, flagReady]);

  const toBlob = () => new Promise((resolve) => canvasRef.current.toBlob(resolve, "image/png"));
  const download = async () => {
    const blob = await toBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "cartao-doador-mainga.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const share = async () => {
    buzz();
    const blob = await toBlob();
    if (!blob) return;
    const file = new File([blob], "cartao-doador-mainga.png", { type: "image/png" });
    const text = mode === "doei"
      ? `Acabei de doar sangue (${type}). Junte-se à Mainga: ${SITE_URL}`
      : `Sou doador de sangue ${type}. Junte-se à Mainga: ${SITE_URL}`;
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text }); return; } catch (err) { if (err?.name === "AbortError") return; }
    }
    download();
  };

  return (
    <div className="rounded-2xl p-5 sm:p-6 grid md:grid-cols-[minmax(0,320px)_1fr] gap-6 items-start" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
      <div className="mx-auto w-full" style={{ maxWidth: 320 }}>
        <canvas
          ref={canvasRef}
          className="w-full rounded-2xl"
          style={{ aspectRatio: "1080 / 1350", boxShadow: "0 10px 34px rgba(0,0,0,0.55)", background: "#14100D" }}
          aria-label="Pré-visualização do seu cartão de doador"
        />
      </div>

      <div>
        <Field label="O seu nome no cartão">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={28} className={inputClass} style={inputStyle} placeholder="Ex: Maria Fernandes" />
        </Field>

        <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>Grupo sanguíneo</div>
        <div className="flex gap-2 flex-wrap mb-5">
          {BLOOD_TYPES.map((bt) => (
            <button
              key={bt}
              onClick={() => setType(bt)}
              aria-pressed={type === bt}
              className="px-3.5 h-10 rounded-full text-sm font-bold"
              style={{ fontFamily: "'JetBrains Mono', monospace", background: type === bt ? C.garnet : C.surfaceRaised, color: type === bt ? "#fff" : C.muted, border: `1.5px solid ${type === bt ? C.garnet : C.line}` }}
            >
              {bt}
            </button>
          ))}
        </div>

        <div className="flex gap-2 mb-6">
          {[["sou", "Sou doador"], ["doei", "Acabei de doar"]].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setMode(id)}
              aria-pressed={mode === id}
              className="px-4 py-2 rounded-full text-sm font-semibold"
              style={{ background: mode === id ? C.garnetSoft : "transparent", color: mode === id ? C.garnet : C.muted, border: `1px solid ${mode === id ? C.garnet : C.line}` }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex gap-2 flex-wrap">
          <Btn icon={Send} onClick={share}>Partilhar</Btn>
          <Btn variant="ghost" onClick={download}>Descarregar imagem</Btn>
        </div>
        <p className="text-xs mt-4" style={{ color: C.faint }}>
          Cada cartão partilhado no estado do WhatsApp ou nas redes pode convencer mais uma pessoa a doar. O cartão não leva o seu telefone nem a sua localização.
        </p>
      </div>
    </div>
  );
}

/* ---------- A VIAGEM DE UMA GOTA ---------- */
const JOURNEY_STAGES = [
  { icon: Droplet, title: "A doação", text: "Doa-se cerca de 450 ml, menos de meio litro. A colheita demora 10 a 15 minutos, feita por profissionais, com material novo e esterilizado." },
  { icon: ShieldCheck, title: "Os testes", text: "Antes de ser usada, cada doação é testada para infeções que podem passar pelo sangue, como VIH, hepatites e sífilis. Se algo não estiver bem, não segue." },
  { icon: Activity, title: "A separação", text: "O sangue pode ser separado em glóbulos vermelhos, plasma e plaquetas. É assim que uma única doação consegue ajudar até 3 pessoas." },
  { icon: Clock, title: "O armazenamento", text: "Cada parte guarda-se à temperatura certa. Os glóbulos vermelhos duram até cerca de 6 semanas e as plaquetas apenas alguns dias. Por isso é preciso doar com regularidade." },
  { icon: Heart, title: "O hospital", text: "Chega a quem precisa: um parto difícil, um acidente, uma criança com anemia grave. Alguém que nunca vai saber o seu nome vai ficar a dever-lhe a vida." },
];

function DropJourney({ onRegister }) {
  const [idx, setIdx] = useState(0);
  const stage = JOURNEY_STAGES[idx];
  const Icon = stage.icon;
  const last = idx === JOURNEY_STAGES.length - 1;
  const pct = (idx / (JOURNEY_STAGES.length - 1)) * 100;
  const go = (n) => { buzz(); setIdx(Math.max(0, Math.min(JOURNEY_STAGES.length - 1, n))); };

  return (
    <div className="rounded-2xl p-5 sm:p-6" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
      {/* caminho com a gota a andar */}
      <div className="relative mx-3 mt-2 mb-8" style={{ height: 44 }}>
        <div className="absolute left-0 right-0 top-1/2 h-1 rounded-full" style={{ background: C.line, transform: "translateY(-50%)" }} />
        <div className="absolute left-0 top-1/2 h-1 rounded-full" style={{ width: `${pct}%`, background: C.garnet, transform: "translateY(-50%)", transition: "width .6s cubic-bezier(.4,0,.2,1)" }} />
        {JOURNEY_STAGES.map((st, i) => (
          <button
            key={st.title}
            onClick={() => go(i)}
            aria-label={st.title}
            aria-current={i === idx}
            className="absolute top-1/2 w-4 h-4 rounded-full"
            style={{ left: `${(i / (JOURNEY_STAGES.length - 1)) * 100}%`, transform: "translate(-50%, -50%)", background: i <= idx ? C.garnet : C.surfaceRaised, border: `2px solid ${i <= idx ? C.garnet : C.line}` }}
          />
        ))}
        <svg
          viewBox="0 0 24 32"
          className="absolute"
          style={{ top: -2, width: 28, height: 37, left: `${pct}%`, transform: "translateX(-50%)", transition: "left .6s cubic-bezier(.4,0,.2,1)", filter: "drop-shadow(0 3px 8px rgba(198,41,61,0.6))" }}
          aria-hidden="true"
        >
          <path d="M12 1C12 1 2 14 2 21a10 10 0 0 0 20 0C22 14 12 1 12 1z" fill={C.garnet} />
          <path d="M8 19a5 5 0 0 0 4 5" stroke="rgba(255,255,255,0.55)" strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      </div>

      <div key={idx} className="fadeUp min-h-[150px]">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: C.garnetSoft }}>
            <Icon size={20} color={C.garnet} />
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide" style={{ color: C.gold, fontFamily: "'JetBrains Mono', monospace" }}>Passo {idx + 1} de {JOURNEY_STAGES.length}</div>
            <div className="text-xl font-extrabold" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{stage.title}</div>
          </div>
        </div>
        <p className="text-sm" style={{ color: C.muted }}>{stage.text}</p>
      </div>

      <div className="flex items-center justify-between gap-3 mt-4">
        <Btn variant="ghost" onClick={() => go(idx - 1)} disabled={idx === 0}>Anterior</Btn>
        {last ? (
          <Btn icon={Droplet} onClick={onRegister}>Quero fazer parte</Btn>
        ) : (
          <Btn icon={ArrowRight} onClick={() => go(idx + 1)}>Seguinte</Btn>
        )}
      </div>
      <p className="text-[11px] mt-4" style={{ color: C.faint }}>Descrição geral do percurso do sangue. Os detalhes variam conforme o banco de sangue.</p>
    </div>
  );
}

function CompatibilityGuide() {
  const [mine, setMine] = useState("O+");
  const canGiveTo = BLOOD_TYPES.filter((t) => compatibleDonorTypes(t).includes(mine));
  const canReceiveFrom = compatibleDonorTypes(mine);
  const chip = (t, tone) => (
    <span key={t} className="inline-flex items-center justify-center rounded-full font-bold" style={{ minWidth: 46, height: 36, padding: "0 10px", background: tone === "give" ? C.garnetSoft : C.greenSoft, color: tone === "give" ? C.garnet : C.green, fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}>
      {t}
    </span>
  );
  return (
    <div className="rounded-2xl p-5 sm:p-6" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
      <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>O meu grupo sanguíneo</div>
      <div className="flex gap-2 flex-wrap mb-5">
        {BLOOD_TYPES.map((t) => (
          <button
            key={t}
            onClick={() => setMine(t)}
            aria-pressed={mine === t}
            className="px-3.5 h-10 rounded-full text-sm font-bold"
            style={{ fontFamily: "'JetBrains Mono', monospace", background: mine === t ? C.garnet : C.surfaceRaised, color: mine === t ? "#fff" : C.muted, border: `1.5px solid ${mine === t ? C.garnet : C.line}` }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <div className="text-sm font-bold mb-2" style={{ color: C.paper }}>Posso doar para</div>
          <div className="flex gap-1.5 flex-wrap">{canGiveTo.map((t) => chip(t, "give"))}</div>
        </div>
        <div>
          <div className="text-sm font-bold mb-2" style={{ color: C.paper }}>Posso receber de</div>
          <div className="flex gap-1.5 flex-wrap">{canReceiveFrom.map((t) => chip(t, "get"))}</div>
        </div>
      </div>
      <p className="text-xs mt-4" style={{ color: C.faint }}>
        Guia geral de compatibilidade. A decisão final é sempre da equipa de saúde do hospital ou banco de sangue.
      </p>
    </div>
  );
}

const FAQ_ITEMS = [
  ["A Mainga é gratuita?", "Sim, para doadores e para famílias. Não cobramos nada, não vendemos sangue e não vendemos contactos de ninguém."],
  ["Quem pode doar sangue?", "Pessoas entre 18 e 69 anos, com boa saúde. Entre duas doações é preciso esperar pelo menos 3 meses (homens) ou 4 meses (mulheres). Antes de cada doação, a equipa de saúde faz uma triagem rápida e decide se pode doar nesse dia."],
  ["Quanto tempo demora doar?", "A colheita em si demora cerca de 10 a 15 minutos. Com a triagem e o descanso no fim, conte com cerca de uma hora."],
  ["Dói?", "Sente-se uma picada de agulha, como numa análise ao sangue. A maioria das pessoas diz que o mais difícil é decidir ir."],
  ["Tenho uma doença ou tomo medicação. Posso doar?", "Depende. Diga sempre à equipa de saúde na triagem. É ela que decide, para proteger tanto a si como a quem recebe o sangue."],
  ["Quem vê o meu número de telefone?", "Só quem tem conta e carrega em \"revelar contacto\", e com um limite diário de segurança. O seu número não aparece aberto no site."],
  ["A Mainga recolhe ou guarda sangue?", "Não. A Mainga liga quem precisa a quem pode doar. A colheita é sempre feita em hospitais e bancos de sangue."],
  ["Como sei que um pedido é verdadeiro?", "Procure o selo Verificado: significa que a equipa da Mainga confirmou a identidade da instituição. Qualquer pessoa pode sinalizar um pedido suspeito, e convém sempre confirmar com o hospital antes de se deslocar."],
];

function FaqSection() {
  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
      {FAQ_ITEMS.map(([q, a], i) => (
        <details key={q} className="group" style={{ borderTop: i === 0 ? "none" : `1px solid ${C.line}` }}>
          <summary className="flex items-center justify-between gap-3 px-5 py-4 cursor-pointer list-none font-semibold text-sm" style={{ color: C.paper }}>
            {q}
            <ChevronRight size={16} color={C.muted} className="shrink-0 transition-transform group-open:rotate-90" />
          </summary>
          <p className="px-5 pb-4 text-sm" style={{ color: C.muted }}>{a}</p>
        </details>
      ))}
    </div>
  );
}

/* ---------- O meu percurso: lembrete da próxima doação + medalhas (guardado só no telemóvel) ---------- */
const DONATIONS_KEY = "mainga_donations_v1";
const BADGES = [
  { id: "gota", min: 1, name: "Primeira gota", desc: "Registou a 1.ª doação", icon: Droplet },
  { id: "confianca", min: 3, name: "Doador de confiança", desc: "3 doações", icon: ShieldCheck },
  { id: "coracao", min: 5, name: "Coração de ouro", desc: "5 doações", icon: Heart },
  { id: "heroi", min: 10, name: "Herói do sangue", desc: "10 doações", icon: Activity },
  { id: "lenda", min: 20, name: "Lenda da Mainga", desc: "20 doações", icon: Users },
];

function loadDonationLog() {
  try {
    const raw = JSON.parse(localStorage.getItem(DONATIONS_KEY) || "{}");
    const dates = Array.isArray(raw.dates) ? raw.dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
    return { dates: [...new Set(dates)].sort().reverse(), sex: raw.sex === "feminino" || raw.sex === "masculino" ? raw.sex : "" };
  } catch {
    return { dates: [], sex: "" };
  }
}
function saveDonationLog(log) {
  try { localStorage.setItem(DONATIONS_KEY, JSON.stringify(log)); } catch { /* sem armazenamento: continua a funcionar até fechar */ }
}
function isoToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function formatPtDate(d) {
  try { return d.toLocaleDateString("pt-PT", { day: "numeric", month: "long", year: "numeric" }); } catch { return d.toDateString(); }
}
function buildReminderIcs(eligibleDate) {
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const next = new Date(eligibleDate); next.setDate(next.getDate() + 1);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Mainga//Lembrete//PT", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:mainga-${ymd(eligibleDate)}-${Date.now()}@doarmainga.com`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${ymd(eligibleDate)}`,
    `DTEND;VALUE=DATE:${ymd(next)}`,
    "SUMMARY:Já pode voltar a doar sangue",
    `DESCRIPTION:Já passou o tempo de espera desde a sua última doação. Veja os pedidos perto de si em ${SITE_URL}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Já pode voltar a doar sangue", "TRIGGER:PT9H", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}

function MeuPercurso({ knownSex, hasProfile, onRegister, onGoRequests }) {
  const [log, setLog] = useState(() => loadDonationLog());
  const [date, setDate] = useState(isoToday());
  const [error, setError] = useState("");
  const [celebrate, setCelebrate] = useState(null);
  const now = useNow(60000);

  const sex = knownSex || log.sex || "";
  const count = log.dates.length;
  const latest = log.dates[0] || null;
  const intervalDays = DONATION_INTERVAL_DAYS[sex] || DONATION_INTERVAL_DAYS.default;
  const eligibleDate = latest ? donorEligibleDate(latest, sex) : null;
  const daysLeft = eligibleDate ? Math.ceil((eligibleDate.getTime() - now) / 86400000) : 0;
  const canDonate = !latest || daysLeft <= 0;
  const progress = latest ? Math.min(1, Math.max(0, 1 - daysLeft / intervalDays)) : 0;
  const earned = BADGES.filter((b) => count >= b.min);
  const nextBadge = BADGES.find((b) => count < b.min);
  const topBadge = earned[earned.length - 1];

  const update = (next) => { setLog(next); saveDonationLog(next); };
  const addDonation = () => {
    setError("");
    if (!date) { setError("Escolha a data da doação."); return; }
    if (date > isoToday()) { setError("Essa data ainda não chegou."); return; }
    if (log.dates.includes(date)) { setError("Essa doação já está registada."); return; }
    const before = BADGES.filter((b) => count >= b.min).length;
    const next = { ...log, dates: [...log.dates, date].sort().reverse() };
    update(next);
    buzz();
    const after = BADGES.filter((b) => next.dates.length >= b.min);
    setCelebrate({ key: Date.now(), badge: after.length > before ? after[after.length - 1] : null });
  };
  const removeDonation = (d) => update({ ...log, dates: log.dates.filter((x) => x !== d) });
  const chooseSex = (s) => update({ ...log, sex: s });
  const downloadIcs = () => {
    if (!eligibleDate) return;
    const blob = new Blob([buildReminderIcs(eligibleDate)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "lembrete-mainga.ics";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const shareText = count > 0
    ? `Já doei sangue ${count} ${count === 1 ? "vez" : "vezes"}${topBadge ? ` e tenho a medalha «${topBadge.name}» na Mainga` : ""}. Doar é grátis e pode salvar vidas. Junte-se: ${SITE_URL}`
    : `Vou começar a doar sangue. Junte-se a mim na Mainga: ${SITE_URL}`;

  return (
    <div className="rounded-2xl p-5 sm:p-6" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
      {celebrate && <DropBurst key={celebrate.key} />}
      {celebrate?.badge && (
        <div className="fadeUp rounded-xl p-3.5 mb-5 flex items-center gap-3" style={{ background: C.goldSoft, border: `1px solid ${C.gold}` }} role="status">
          <celebrate.badge.icon size={22} color={C.gold} />
          <div className="text-sm"><b>Nova medalha: {celebrate.badge.name}!</b> Obrigado por doar. Pode ter ajudado até 3 pessoas.</div>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>Próxima doação</div>
          {!latest ? (
            <p className="text-sm mb-4" style={{ color: C.muted }}>
              Registe a data da sua última doação e a Mainga diz-lhe quando pode doar outra vez. Fica guardado só neste telemóvel.
            </p>
          ) : canDonate ? (
            <div className="rounded-xl p-4 mb-4" style={{ background: C.greenSoft, border: `1px solid ${C.green}` }}>
              <div className="font-extrabold text-lg" style={{ color: C.green }}>Já pode doar outra vez</div>
              <p className="text-sm mt-1" style={{ color: C.muted }}>Passaram-se pelo menos {intervalDays} dias desde {formatPtDate(new Date(latest + "T12:00:00"))}.</p>
              <div className="mt-3"><Btn variant="primary" onClick={onGoRequests} icon={ArrowRight}>Ver pedidos perto de mim</Btn></div>
            </div>
          ) : (
            <div className="rounded-xl p-4 mb-4" style={{ background: C.surfaceRaised, border: `1px solid ${C.line}` }}>
              <div className="font-extrabold text-3xl" style={{ fontFamily: "'Bricolage Grotesque', sans-serif", color: C.paper }}>
                {daysLeft} {daysLeft === 1 ? "dia" : "dias"}
              </div>
              <p className="text-sm mt-1" style={{ color: C.muted }}>para poder doar de novo, a {formatPtDate(eligibleDate)}.</p>
              <div className="h-2 rounded-full mt-3 overflow-hidden" style={{ background: C.line }} role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full" style={{ width: `${progress * 100}%`, background: C.garnet, transition: "width .6s ease" }} />
              </div>
              <div className="mt-3"><Btn variant="subtle" onClick={downloadIcs}>Guardar no calendário</Btn></div>
            </div>
          )}

          {!knownSex && (
            <div className="mb-4">
              <div className="text-xs mb-1.5" style={{ color: C.faint }}>Para calcular o intervalo certo:</div>
              <div className="flex gap-2">
                {[["masculino", "Homem (90 dias)"], ["feminino", "Mulher (120 dias)"]].map(([id, label]) => (
                  <button key={id} onClick={() => chooseSex(id)} aria-pressed={sex === id} className="px-3.5 py-2 rounded-full text-xs font-semibold"
                    style={{ background: sex === id ? C.garnetSoft : "transparent", color: sex === id ? C.garnet : C.muted, border: `1px solid ${sex === id ? C.garnet : C.line}` }}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Field label="Data da doação">
            <input type="date" value={date} max={isoToday()} onChange={(e) => setDate(e.target.value)} className={inputClass} style={inputStyle} />
          </Field>
          {error && <div className="text-xs mb-2" style={{ color: C.garnet }} role="alert">{error}</div>}
          <Btn icon={Droplet} onClick={addDonation}>Registei uma doação</Btn>

          {log.dates.length > 0 && (
            <div className="mt-5">
              <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>As minhas doações</div>
              <ul className="space-y-1.5">
                {log.dates.slice(0, 6).map((d) => (
                  <li key={d} className="flex items-center justify-between text-sm" style={{ color: C.muted }}>
                    <span>{formatPtDate(new Date(d + "T12:00:00"))}</span>
                    <button onClick={() => removeDonation(d)} aria-label={`Apagar a doação de ${d}`} className="p-1" style={{ color: C.faint }}><X size={14} /></button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div>
          <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>As minhas medalhas</div>
          <div className="grid grid-cols-3 gap-3 mb-4">
            {BADGES.map((b) => {
              const on = count >= b.min;
              const Icon = b.icon;
              return (
                <div key={b.id} className="text-center" title={b.desc}>
                  <div className="mx-auto w-14 h-14 rounded-full flex items-center justify-center mb-1.5"
                    style={{ background: on ? `radial-gradient(circle at 30% 25%, ${C.gold}, ${C.garnet})` : C.surfaceRaised, border: `1.5px solid ${on ? C.gold : C.line}`, opacity: on ? 1 : 0.45, boxShadow: on ? "0 4px 14px rgba(198,41,61,0.4)" : "none" }}>
                    {on ? <Icon size={22} color="#fff" /> : <Lock size={16} color={C.faint} />}
                  </div>
                  <div className="text-[11px] font-semibold leading-tight" style={{ color: on ? C.paper : C.faint }}>{b.name}</div>
                  <div className="text-[10px] mt-0.5" style={{ color: C.faint }}>{b.desc}</div>
                </div>
              );
            })}
          </div>
          <p className="text-sm mb-4" style={{ color: C.muted }}>
            {count === 0
              ? "Registe a sua primeira doação para ganhar a medalha «Primeira gota»."
              : nextBadge
                ? `Tem ${count} ${count === 1 ? "doação" : "doações"}. Faltam ${nextBadge.min - count} para «${nextBadge.name}».`
                : `Tem ${count} doações. Chegou ao topo. Obrigado!`}
          </p>
          <div className="flex gap-2 flex-wrap">
            <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg font-semibold text-sm" style={{ background: C.green, color: "#08140d" }}>
              <Send size={16} /> Partilhar no WhatsApp
            </a>
            {!hasProfile && <Btn variant="ghost" onClick={onRegister}>Registar-me como doador</Btn>}
          </div>
          <p className="text-xs mt-4" style={{ color: C.faint }}>
            Os dados ficam só neste telemóvel e não são enviados a ninguém. Se limpar os dados do navegador, perdem-se. Os intervalos (90 dias para homens, 120 para mulheres) são orientação geral: confirme sempre no banco de sangue antes de doar.
          </p>
        </div>
      </div>
    </div>
  );
}

/* ---------- Mural de agradecimentos ---------- */
const THANKS_KINDS = {
  doador: "Doei sangue",
  familia: "A minha família foi ajudada",
  instituicao: "Instituição parceira",
};
function validateThanksMessage(msg) {
  const m = msg.trim();
  if (m.length < 20) return "Escreva pelo menos 20 caracteres.";
  if (m.length > 280) return "Máximo de 280 caracteres.";
  if (/\d{7,}/.test(m.replace(/[\s.\-()+]/g, ""))) return "Não escreva números de telefone.";
  if (/https?:|www\.|\.com\b|\.ao\b|@\w/i.test(m)) return "Não escreva links nem contas de redes sociais.";
  return "";
}

function Mural({ items, loggedIn, onRequireLogin, onSubmit, defaultName }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("doador");
  const [message, setMessage] = useState("");
  const [name, setName] = useState(defaultName || "");
  const [province, setProvince] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const approved = items.filter((i) => i.approved);
  const visible = showAll ? approved : approved.slice(0, 4);

  const start = () => { if (!loggedIn) { onRequireLogin(); return; } setOpen(true); };
  const send = async () => {
    const problem = validateThanksMessage(message);
    if (problem) { setError(problem); return; }
    setError(""); setSending(true);
    const ok = await onSubmit({ kind, message: message.trim(), authorName: (name.trim() || "Anónimo").slice(0, 30), province: province || null });
    setSending(false);
    if (ok) { setOpen(false); setMessage(""); }
  };

  return (
    <div>
      {approved.length === 0 ? (
        <div className="rounded-2xl p-6 text-center mb-4" style={{ background: C.surface, border: `1px dashed ${C.line}`, color: C.muted }}>
          <Heart size={22} color={C.garnet} className="mx-auto mb-2" />
          <p className="text-sm">Ainda não há mensagens. Seja a primeira pessoa a deixar uma.</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3 mb-4">
          {visible.map((m) => (
            <figure key={m.id} className="rounded-2xl p-4" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
              <blockquote className="text-sm leading-relaxed" style={{ color: C.paper }}>«{m.message}»</blockquote>
              <figcaption className="mt-3 flex items-center gap-2 flex-wrap text-xs" style={{ color: C.muted }}>
                <Badge tone={m.kind === "familia" ? "gold" : "garnet"}>{THANKS_KINDS[m.kind] || "Mensagem"}</Badge>
                <span>{m.name}{m.province ? `, ${m.province}` : ""}</span>
                <span style={{ color: C.faint }}>· {timeAgo(m.createdAt)}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {approved.length > 4 && !showAll && (
        <button onClick={() => setShowAll(true)} className="text-sm font-semibold mb-4" style={{ color: C.gold }}>Ver todas as mensagens ({approved.length})</button>
      )}

      {items.some((i) => !i.approved && i.mine) && (
        <p className="text-xs mb-4" style={{ color: C.muted }} role="status">A sua mensagem está a aguardar revisão. Aparece aqui assim que for aprovada.</p>
      )}

      {!open ? (
        <Btn icon={Heart} onClick={start}>Deixar uma mensagem</Btn>
      ) : (
        <div className="rounded-2xl p-5 fadeUp" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
          <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>Quem é você?</div>
          <div className="flex gap-2 flex-wrap mb-4">
            {Object.entries(THANKS_KINDS).map(([id, label]) => (
              <button key={id} onClick={() => setKind(id)} aria-pressed={kind === id} className="px-3.5 py-2 rounded-full text-xs font-semibold"
                style={{ background: kind === id ? C.garnetSoft : "transparent", color: kind === id ? C.garnet : C.muted, border: `1px solid ${kind === id ? C.garnet : C.line}` }}>{label}</button>
            ))}
          </div>
          <Field label="A sua mensagem">
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={280} rows={4} className={inputClass} style={inputStyle}
              placeholder="Ex: Doei pela primeira vez hoje. Pensei no meu tio e senti que valeu a pena." />
            <div className="text-xs mt-1 text-right" style={{ color: C.faint }}>{message.length}/280</div>
          </Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Primeiro nome (opcional)">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} className={inputClass} style={inputStyle} placeholder="Anónimo" />
            </Field>
            <Field label="Província (opcional)">
              <select value={province} onChange={(e) => setProvince(e.target.value)} className={inputClass} style={inputStyle}>
                <option value="">Não indicar</option>
                {PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </Field>
          </div>
          {error && <div className="text-xs mb-3" style={{ color: C.garnet }} role="alert">{error}</div>}
          <div className="flex gap-2 flex-wrap">
            <Btn icon={Send} onClick={send} disabled={sending}>{sending ? "A enviar..." : "Enviar para revisão"}</Btn>
            <Btn variant="ghost" onClick={() => setOpen(false)}>Cancelar</Btn>
          </div>
          <p className="text-xs mt-3" style={{ color: C.faint }}>
            Antes de aparecer, a equipa lê todas as mensagens. Não escreva telefones, links, nomes completos de doentes nem dados de saúde de outras pessoas.
          </p>
        </div>
      )}
    </div>
  );
}

/* ---------- Mito ou verdade ---------- */
const MYTH_QUESTIONS = [
  { s: "Uma única doação de sangue pode ajudar até 3 pessoas.", a: true, why: "O sangue doado é separado em componentes (glóbulos vermelhos, plasma e plaquetas), e cada um pode ajudar um doente diferente." },
  { s: "Doar sangue dói muito.", a: false, why: "Sente-se apenas a picada da agulha, como numa análise ao sangue. O resto é ficar sentado ou deitado cerca de dez minutos." },
  { s: "Quem doa sangue fica fraco durante semanas.", a: false, why: "A maioria das pessoas sente-se bem pouco depois, desde que descanse, coma e beba água. O corpo repõe o líquido em horas e as células em semanas." },
  { s: "Só quem tem sangue do tipo O pode doar.", a: false, why: "Todos os grupos sanguíneos são precisos. O tipo O- serve a mais pessoas, mas os doentes também precisam de A, B e AB." },
  { s: "Doar sangue tem de ser sempre voluntário e sem pagamento.", a: true, why: "É a regra recomendada pela Organização Mundial da Saúde: o sangue de quem doa por vontade própria é o mais seguro. Na Mainga também ninguém paga nem recebe." },
  { s: "Pode apanhar-se uma doença por doar sangue.", a: false, why: "O material (agulha e saco) é novo, esterilizado e de uso único. Não há risco de apanhar nada por doar." },
  { s: "Depois de doar, é preciso esperar alguns meses antes de doar outra vez.", a: true, why: "O corpo precisa de tempo para repor o ferro e as células. O intervalo costuma ser de cerca de 3 meses para homens e 4 para mulheres, mas confirme no banco de sangue." },
  { s: "Comer bem e beber água antes de doar ajuda a sentir-se melhor.", a: true, why: "Ir de estômago vazio é uma das causas mais comuns de tonturas. Coma algo leve e beba água antes, e descanse um pouco depois." },
];

function mythResult(score, total) {
  const r = score / total;
  if (r === 1) return { title: "Mestre do sangue", text: "Não falhou nenhuma. Agora desafie quem conhece." };
  if (r >= 0.75) return { title: "Quase perfeito", text: "Sabe bem do assunto. Partilhe com quem ainda tem dúvidas." };
  if (r >= 0.5) return { title: "Está no bom caminho", text: "Já sabe o essencial. Veja as respostas que falhou e partilhe." };
  return { title: "Ainda há muito a descobrir", text: "Não faz mal: muita gente acredita nestes mitos. Por isso é que este jogo existe." };
}

function MitoOuVerdade({ onRegister }) {
  const [order] = useState(() => {
    const a = MYTH_QUESTIONS.map((_, i) => i);
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  });
  const [round, setRound] = useState(0);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState(null);
  const [score, setScore] = useState(0);
  const seq = useMemo(() => {
    const a = [...order];
    // em cada nova ronda, outra ordem
    for (let k = 0; k < round; k++) a.push(a.shift());
    return round === 0 ? a : [...a].reverse();
  }, [order, round]);
  const total = seq.length;
  const done = i >= total;
  const q = !done ? MYTH_QUESTIONS[seq[i]] : null;
  const answered = picked !== null;
  const correct = answered && picked === q.a;

  const answer = (v) => {
    if (answered) return;
    setPicked(v);
    if (v === q.a) setScore((s) => s + 1);
    buzz();
  };
  const next = () => { setPicked(null); setI((n) => n + 1); };
  const again = () => { setRound((r) => r + 1); setI(0); setScore(0); setPicked(null); };
  const res = done ? mythResult(score, total) : null;
  const shareText = `Acertei ${score} de ${total} no «Mito ou verdade» da Mainga sobre doar sangue. Consegue fazer melhor? ${SITE_URL}`;

  return (
    <div className="rounded-2xl p-5 sm:p-6" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
      {!done ? (
        <>
          <div className="flex items-center justify-between mb-4 text-xs" style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>
            <span>Pergunta {i + 1} de {total}</span>
            <span>Pontos: {score}</span>
          </div>
          <div className="h-1.5 rounded-full mb-5 overflow-hidden" style={{ background: C.line }}>
            <div className="h-full rounded-full" style={{ width: `${(i / total) * 100}%`, background: C.garnet, transition: "width .4s ease" }} />
          </div>
          <p key={i} className="fadeUp text-xl sm:text-2xl font-extrabold leading-snug mb-6" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>«{q.s}»</p>
          <div className="grid grid-cols-2 gap-3 mb-4">
            {[[false, "Mito"], [true, "Verdade"]].map(([v, label]) => {
              const isPicked = picked === v;
              const isRight = answered && q.a === v;
              const bg = !answered ? C.surfaceRaised : isRight ? C.greenSoft : isPicked ? C.garnetSoft : C.surfaceRaised;
              const bd = !answered ? C.line : isRight ? C.green : isPicked ? C.garnet : C.line;
              return (
                <button key={label} onClick={() => answer(v)} disabled={answered} aria-pressed={isPicked}
                  className="py-4 rounded-xl text-lg font-extrabold transition-transform active:scale-[0.97]"
                  style={{ background: bg, border: `2px solid ${bd}`, color: C.paper, opacity: answered && !isRight && !isPicked ? 0.5 : 1 }}>
                  {label}
                </button>
              );
            })}
          </div>
          {answered && (
            <div className="fadeUp rounded-xl p-4" role="status" style={{ background: correct ? C.greenSoft : C.garnetSoft, border: `1px solid ${correct ? C.green : C.garnet}` }}>
              <div className="font-extrabold mb-1" style={{ color: correct ? C.green : C.garnet }}>{correct ? "Certo!" : `Não bem. Era ${q.a ? "verdade" : "mito"}.`}</div>
              <p className="text-sm" style={{ color: C.paper }}>{q.why}</p>
              <div className="mt-3"><Btn icon={ArrowRight} onClick={next}>{i + 1 >= total ? "Ver o meu resultado" : "Seguinte"}</Btn></div>
            </div>
          )}
        </>
      ) : (
        <div className="text-center fadeUp">
          <DropBurst key={`r${round}`} />
          <div className="text-xs uppercase tracking-widest mb-2" style={{ color: C.gold, fontFamily: "'JetBrains Mono', monospace" }}>O seu resultado</div>
          <div className="text-6xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif", color: C.garnet }}>{score}/{total}</div>
          <div className="text-xl font-extrabold mb-2">{res.title}</div>
          <p className="text-sm mb-5 max-w-sm mx-auto" style={{ color: C.muted }}>{res.text}</p>
          <div className="flex gap-2 justify-center flex-wrap">
            <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg font-semibold text-sm" style={{ background: C.green, color: "#08140d" }}>
              <Send size={16} /> Desafiar amigos no WhatsApp
            </a>
            <Btn variant="ghost" onClick={again}>Jogar outra vez</Btn>
            <Btn variant="subtle" onClick={onRegister}>Quero doar</Btn>
          </div>
        </div>
      )}
      <p className="text-xs mt-5" style={{ color: C.faint }}>
        Informação geral para esclarecer dúvidas. Quem decide se pode doar é a equipa do banco de sangue, no momento.
      </p>
    </div>
  );
}

function InstallCard({ canPrompt, isIOS, onInstall, onDismiss }) {
  return (
    <div className="relative rounded-2xl p-5 flex items-start gap-4" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
      <img src="/icon-192.png" alt="" width={48} height={48} className="rounded-xl shrink-0" style={{ boxShadow: "0 2px 8px rgba(0,0,0,0.5)" }} />
      <div className="flex-1 min-w-0">
        <div className="font-bold text-sm mb-0.5" style={{ color: C.paper }}>Tenha a Mainga no telemóvel</div>
        {canPrompt ? (
          <>
            <p className="text-xs mb-3" style={{ color: C.muted }}>Abre num toque, como uma aplicação, e recebe os pedidos mais depressa. Não ocupa quase espaço e não precisa de loja.</p>
            <Btn icon={ArrowRight} onClick={onInstall}>Instalar</Btn>
          </>
        ) : isIOS ? (
          <p className="text-xs" style={{ color: C.muted }}>
            No Safari, toque em <strong style={{ color: C.paper }}>Partilhar</strong> (o quadrado com a seta) e depois em <strong style={{ color: C.paper }}>Adicionar ao ecrã principal</strong>.
          </p>
        ) : null}
      </div>
      <button onClick={onDismiss} aria-label="Fechar" className="absolute top-3 right-3" style={{ color: C.faint }}><X size={16} /></button>
    </div>
  );
}

function SkeletonCard() {
  return (
    <div className="rounded-xl p-4 skeleton" style={{ background: C.surface, border: `1px solid ${C.line}`, height: 132 }}>
      <div className="h-4 w-1/3 rounded mb-3" style={{ background: C.surfaceRaised }} />
      <div className="h-3 w-2/3 rounded mb-2" style={{ background: C.surfaceRaised }} />
      <div className="h-3 w-1/2 rounded" style={{ background: C.surfaceRaised }} />
    </div>
  );
}

function Feed({ requests, donors, stats, currentUserId, myBloodType, verifiedRequesters, institutions = [], onCloseRequest, onReportRequest, goPublicar, goDoar, goProcurar, goInstituicao, loading, lastUpdated, refreshing, onRefresh, installSlot, myName, mySex, hasProfile, thanks = [], thanksReady, loggedIn, onRequireLogin, onSubmitThanks, lang }) {
  const nowTick = useNow();
  const [filterProvince, setFilterProvince] = useState("Todas");
  const [onlyVerified, setOnlyVerified] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const open = requests.filter((r) => r.status === "aberto" && r.approved);
  const URGENCY_ORDER = { critica: 0, alta: 1, moderada: 2 };
  const isVerified = (r) => !!verifiedRequesters?.[r.requesterUserId];
  const shown = open
    .filter((r) => filterProvince === "Todas" || r.province === filterProvince)
    .filter((r) => !onlyVerified || isVerified(r))
    .filter((r) => !onlyMine || !myBloodType || compatibleDonorTypes(r.bloodType).includes(myBloodType))
    .sort((a, b) =>
      URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency] ||
      Number(isVerified(b)) - Number(isVerified(a)) ||
      b.createdAt - a.createdAt
    );
  const pendingMine = requests.filter((r) => r.status === "aberto" && !r.approved && r.requesterUserId === currentUserId);
  const verifiedCount = open.filter(isVerified).length;
  const approvedInstitutions = institutions.filter((i) => i.status === "aprovada");

  return (
    <div className="fadeUp">
      <HeroSection stats={stats} lang={lang} goPublicar={goPublicar} goDoar={goDoar} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-2">
        <StatCard label={t(lang, "stat_open")} value={stats.openRequests} tone="garnet" />
        {stats.criticalOpen > 0 && <StatCard label={t(lang, "stat_critical")} value={stats.criticalOpen} tone="gold" pulse />}
        <StatCard label={t(lang, "stat_donors")} value={stats.totalDonors} tone="green" />
        <StatCard label={t(lang, "stat_provinces")} value={Object.keys(stats.byProvince).length} tone="gold" />
      </div>
      <p className="text-xs mb-10" style={{ color: C.faint, minHeight: "1em" }}>
        {stats.diasporaCount > 0
          ? `+ ${stats.diasporaCount} apoiante${stats.diasporaCount > 1 ? "s" : ""} na diáspora a ajudar a espalhar os pedidos`
          : ""}
      </p>

      {/* pedidos urgentes: o que importa vem logo a seguir às acções principais */}
      <section id="pedidos" className="mb-14 scroll-mt-20">
        <SectionTitle kicker={lang === "en" ? "Right now" : "Agora mesmo"} title={lang === "en" ? "Urgent blood requests" : "Pedidos urgentes de sangue"}>
          {lang === "en" ? "Pick a province to see who needs help near you." : "Escolha a sua província para ver quem precisa de ajuda perto de si."}
        </SectionTitle>

        <div className="flex items-center justify-between mb-3 text-xs" style={{ color: C.faint }}>
          <span>Atualizado {timeAgo(lastUpdated || nowTick)}. Atualiza sozinho.</span>
          <button onClick={onRefresh} disabled={refreshing} className="inline-flex items-center gap-1.5 font-semibold" style={{ color: C.muted }} aria-label="Atualizar pedidos agora">
            <RefreshCw size={13} style={{ animation: refreshing ? "spin 0.8s linear infinite" : "none" }} /> Atualizar
          </button>
        </div>
        <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={filterProvince}
              onChange={(e) => setFilterProvince(e.target.value)}
              className={inputClass}
              style={{ ...inputStyle, width: "auto" }}
              aria-label="Filtrar por província"
            >
              <option value="Todas">Todas as províncias</option>
              {PROVINCES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <button
              onClick={() => setOnlyVerified((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-sm font-semibold"
              style={{
                background: onlyVerified ? C.greenSoft : "transparent",
                color: onlyVerified ? C.green : C.muted,
                border: `1px solid ${onlyVerified ? C.green : C.line}`,
              }}
              aria-pressed={onlyVerified}
            >
              <ShieldCheck size={15} /> Só verificados{verifiedCount > 0 ? ` (${verifiedCount})` : ""}
            </button>
            {myBloodType && (
              <button
                onClick={() => setOnlyMine((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-sm font-semibold"
                style={{ background: onlyMine ? C.garnetSoft : "transparent", color: onlyMine ? C.garnet : C.muted, border: `1px solid ${onlyMine ? C.garnet : C.line}` }}
                aria-pressed={onlyMine}
              >
                <Droplet size={14} /> Posso ajudar ({myBloodType})
              </button>
            )}
          </div>
          <Btn variant="gold" icon={Radio} onClick={goPublicar}>
            Publicar pedido urgente
          </Btn>
        </div>

        {pendingMine.length > 0 && (
          <div className="mb-4 rounded-lg p-3 text-xs" style={{ background: C.goldSoft, color: C.gold }}>
            Tem {pendingMine.length} pedido{pendingMine.length > 1 ? "s" : ""} à espera de aprovação de um
            administrador antes de aparecer aqui para todos.
          </div>
        )}

        {loading && open.length === 0 ? (
          <div className="space-y-3" aria-busy="true" aria-label="A carregar pedidos">
            <SkeletonCard /><SkeletonCard /><SkeletonCard />
          </div>
        ) : shown.length === 0 ? (
          <div
            className="text-center py-12 px-5 rounded-xl"
            style={{ background: C.surface, border: `1px dashed ${C.line}`, color: C.muted }}
          >
            <Heart size={28} color={C.garnet} className="mx-auto mb-3" />
            <p className="font-semibold mb-1" style={{ color: C.paper }}>
              {onlyVerified ? "Nenhum pedido verificado neste momento." : "Sem pedidos aqui neste momento."}
            </p>
            <p className="text-sm mb-5 max-w-sm mx-auto">
              Isso é bom sinal. Registe-se como doador para ser avisado assim que alguém precisar do seu grupo sanguíneo.
            </p>
            <div className="flex gap-2 justify-center flex-wrap">
              <Btn icon={Droplet} onClick={goDoar}>Quero ser doador</Btn>
              {onlyVerified && <Btn variant="ghost" onClick={() => setOnlyVerified(false)}>Ver todos os pedidos</Btn>}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {shown.map((r) => (
              <RequestCard
                key={r.id}
                r={r}
                donors={donors}
                isOwner={r.requesterUserId === currentUserId}
                verifiedInstitution={verifiedRequesters?.[r.requesterUserId]}
                myBloodType={myBloodType}
                onClose={() => onCloseRequest(r.id)}
                onReport={() => onReportRequest(r.id)}
              />
            ))}
          </div>
        )}
      </section>

      {/* como funciona, com fotos */}
      <section className="mb-14">
        <SectionTitle kicker={lang === "en" ? "How it works" : "Como funciona"} title={lang === "en" ? "Three steps. Minutes, not hours." : "Três passos. Minutos, não horas."} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {HOW_STEPS.map((step, i) => {
            const Icon = step.icon;
            return (
              <div key={i} className="rounded-xl overflow-hidden" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
                <div className="relative h-36">
                  <Photo src={HERO_PHOTOS[step.photo].url} className="absolute inset-0 w-full h-full object-cover" />
                  <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(29,22,19,1), rgba(29,22,19,0.1))" }} />
                  <span className="absolute left-4 bottom-3 w-9 h-9 rounded-full flex items-center justify-center font-bold" style={{ background: C.garnet, color: "#fff" }}>{i + 1}</span>
                  <Icon size={20} color={C.paper} className="absolute right-4 bottom-4" />
                </div>
                <div className="p-4">
                  <div className="font-bold text-sm mb-1" style={{ color: C.paper }}>{t(lang, `howit_${i + 1}_t`)}</div>
                  <p className="text-xs" style={{ color: C.muted }}>{t(lang, `howit_${i + 1}_d`)}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* galeria */}
      <section className="mb-14">
        <SectionTitle kicker={lang === "en" ? "Why it matters" : "Porque importa"} title={lang === "en" ? "Behind every donation, a person." : "Por trás de cada doação, uma pessoa."} />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[1, 2, 9, 10].map((n, i) => (
            <div key={n} className={`relative rounded-xl overflow-hidden ${i === 0 ? "col-span-2 md:col-span-2 md:row-span-2" : ""}`} style={{ minHeight: i === 0 ? 260 : 130, border: `1px solid ${C.line}` }}>
              <Photo src={HERO_PHOTOS[n].url} className="absolute inset-0 w-full h-full object-cover" />
              <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(20,16,13,0.9), rgba(20,16,13,0) 60%)" }} />
              <p className="absolute left-3 right-3 bottom-3 text-xs sm:text-sm font-semibold" style={{ color: C.paper }}>{HERO_PHOTOS[n].caption}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex gap-2 flex-wrap">
          <Btn variant="subtle" icon={Search} onClick={goProcurar}>Procurar doadores compatíveis</Btn>
        </div>
      </section>

      {/* instituições e o selo */}
      <section className="mb-14 rounded-2xl p-5 sm:p-7" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
        <div className="flex items-start gap-4 flex-wrap sm:flex-nowrap">
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0" style={{ background: C.greenSoft, border: `1px solid ${C.green}` }}>
            <ShieldCheck size={28} color={C.green} />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-xl sm:text-2xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
              O que significa o selo <span style={{ color: C.green }}>Verificado</span>?
            </h2>
            <p className="text-sm mb-4" style={{ color: C.muted }}>
              Quando vir este selo num pedido, quem o publicou é um hospital, banco de sangue, clínica ou associação cuja identidade a equipa da Mainga confirmou (responsável, contactos e documento ou página oficial). Pode ir com mais confiança.
            </p>
            {approvedInstitutions.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-4">
                {approvedInstitutions.slice(0, 8).map((i) => (
                  <span key={i.id} className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full" style={{ background: C.greenSoft, color: C.green }}>
                    <ShieldCheck size={12} /> {i.name}
                  </span>
                ))}
                {approvedInstitutions.length > 8 && <span className="text-xs self-center" style={{ color: C.faint }}>+ {approvedInstitutions.length - 8}</span>}
              </div>
            )}
            <Btn variant="ghost" icon={Building2} onClick={goInstituicao}>Sou uma instituição: quero o selo</Btn>
          </div>
        </div>
      </section>

      <section id="posso-doar" className="mb-14 scroll-mt-20">
        <SectionTitle kicker={lang === "en" ? "Quick check" : "Teste rápido"} title={lang === "en" ? "Can I donate today?" : "Posso doar sangue hoje?"}>
          Responda a 7 perguntas rápidas e saiba.
        </SectionTitle>
        <EligibilityCheck onRegister={goDoar} />
      </section>

      <section id="jogo" className="mb-14 scroll-mt-20">
        <SectionTitle kicker="Jogue" title="Mito ou verdade?">
          8 perguntas rápidas sobre doar sangue. Descubra quanto sabe e desafie os amigos.
        </SectionTitle>
        <MitoOuVerdade onRegister={goDoar} />
      </section>

      <section id="viagem" className="mb-14 scroll-mt-20">
        <SectionTitle kicker="Para onde vai o seu sangue" title="A viagem de uma gota">
          Do braço de quem doa até quem precisa. Toque nos passos para ver.
        </SectionTitle>
        <DropJourney onRegister={goDoar} />
      </section>

      <section id="cartao" className="mb-14 scroll-mt-20">
        <SectionTitle kicker="Partilhe" title="O seu cartão de doador">
          Crie o seu cartão, veja-o a mudar ao vivo e partilhe no WhatsApp para desafiar os amigos.
        </SectionTitle>
        <DonorCardMaker defaultName={myName ? myName.split(" ").slice(0, 2).join(" ") : ""} defaultType={myBloodType} />
      </section>

      <section id="percurso" className="mb-14 scroll-mt-20">
        <SectionTitle kicker="Só seu" title="O meu percurso de doador">
          Registe as suas doações, saiba quando pode doar outra vez e ganhe medalhas.
        </SectionTitle>
        <MeuPercurso knownSex={mySex} hasProfile={hasProfile} onRegister={goDoar} onGoRequests={() => { const el = document.getElementById("pedidos"); if (el) el.scrollIntoView({ behavior: "smooth" }); else goProcurar(); }} />
      </section>

      {thanksReady && (
        <section id="mural" className="mb-14 scroll-mt-20">
          <SectionTitle kicker="Mural" title="Quem doou, quem foi ajudado">
            Palavras de quem faz parte desta corrente. Todas as mensagens são lidas pela equipa antes de aparecerem.
          </SectionTitle>
          <Mural items={thanks} loggedIn={loggedIn} onRequireLogin={onRequireLogin} onSubmit={onSubmitThanks} defaultName={myName ? myName.split(" ")[0] : ""} />
        </section>
      )}

      {/* compatibilidade e dúvidas */}
      <section className="mb-14">
        <SectionTitle kicker={lang === "en" ? "Good to know" : "Bom saber"} title={lang === "en" ? "Who can give to whom?" : "Quem pode doar a quem?"} />
        <CompatibilityGuide />
      </section>

      <section id="faq" className="mb-14 scroll-mt-20">
        <SectionTitle kicker={lang === "en" ? "Questions" : "Dúvidas frequentes"} title={lang === "en" ? "Everything you wanted to ask" : "Tudo o que gostava de perguntar"} />
        <FaqSection />
      </section>

      {installSlot && <section className="mb-14">{installSlot}</section>}

      {/* convite final */}
      <section className="relative rounded-2xl overflow-hidden text-center" style={{ border: `1px solid ${C.line}` }}>
        <Photo src={HERO_PHOTOS[3].url} className="absolute inset-0 w-full h-full object-cover" style={{ filter: "brightness(0.35)" }} />
        <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(143,31,44,0.55), rgba(20,16,13,0.6))" }} />
        <div className="relative px-5 py-12 sm:py-14">
          <h2 className="text-2xl sm:text-3xl font-extrabold mb-2" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
            {lang === "en" ? "Your blood type may be the one someone is waiting for." : "O seu grupo sanguíneo pode ser o que alguém está à espera."}
          </h2>
          <p className="text-sm mb-6 max-w-md mx-auto" style={{ color: "rgba(245,237,228,0.85)" }}>
            {lang === "en" ? "Registering takes about two minutes and it is free." : "Registar-se demora cerca de dois minutos e é gratuito."}
          </p>
          <Btn icon={Droplet} onClick={goDoar}>{lang === "en" ? "Register as a donor" : "Registar-me como doador"}</Btn>
        </div>
      </section>
    </div>
  );
}

function StatCard({ label, value, tone, pulse }) {
  const shownValue = useCountUp(value);
  const colors = { garnet: C.garnet, green: C.green, gold: C.gold };
  return (
    <div className="rounded-xl p-4 relative overflow-hidden" style={{ background: C.surface, boxShadow: "0 2px 10px rgba(0,0,0,0.35)", border: `1px solid ${pulse ? C.gold : C.line}` }}>
      {pulse && (
        <span
          className="absolute top-3 right-3 w-2 h-2 rounded-full"
          style={{ background: C.gold, animation: "pulseDot 1.4s ease-in-out infinite" }}
        />
      )}
      <div
        className="text-2xl font-extrabold"
        style={{ color: colors[tone], fontFamily: "'JetBrains Mono', monospace" }}
      >
        {shownValue}
      </div>
      <div className="text-xs mt-0.5" style={{ color: C.muted }}>{label}</div>
    </div>
  );
}

function RequestCard({ r, donors, isOwner, verifiedInstitution, myBloodType, onClose, onReport }) {
  const [reported, setReported] = useState(false);

  const compatibleTypes = compatibleDonorTypes(r.bloodType);
  const matches = donors.filter(
    (d) => compatibleTypes.includes(d.bloodType) && d.province === r.province && d.available && donorIsEligible(d)
  );
  const urgencyTone = r.urgency === "critica" ? "garnet" : r.urgency === "alta" ? "gold" : "muted";
  const shareText = buildShareText(r, verifiedInstitution);
  const flagged = (r.reportCount || 0) >= 3;
  const isCompatibleForMe = myBloodType && compatibleTypes.includes(myBloodType);

  const flag = () => {
    if (reported) return;
    onReport();
    setReported(true);
  };

  return (
    <div
      className="rounded-xl p-4 sm:p-5 fadeUp"
      style={{ background: C.surface, boxShadow: "0 2px 10px rgba(0,0,0,0.35)", border: `1px solid ${flagged ? C.gold : isCompatibleForMe ? C.garnet : verifiedInstitution ? C.green : C.line}`, borderLeft: verifiedInstitution && !flagged ? `4px solid ${C.green}` : undefined }}
    >
      {flagged && (
        <div className="flex items-center gap-1.5 mb-3 text-xs font-semibold" style={{ color: C.gold }}>
          <ShieldAlert size={13} /> Sinalizado pela comunidade. Em verificação
        </div>
      )}
      {isCompatibleForMe && !flagged && (
        <div className="flex items-center gap-1.5 mb-3 text-xs font-bold" style={{ color: C.garnet }}>
          <Droplet size={13} fill={C.garnet} /> O seu tipo sanguíneo é compatível com este pedido
        </div>
      )}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3">
          <div
            className="w-14 h-14 rounded-full flex items-center justify-center font-bold shrink-0"
            style={{
              background: C.garnetSoft,
              color: C.garnet,
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: "1.05rem",
            }}
          >
            {r.bloodType}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="font-bold" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
                {r.place}
              </span>
              {verifiedInstitution && <VerifiedSeal name={verifiedInstitution} />}
              <Badge tone={urgencyTone}>
                {r.urgency === "critica" ? "Crítica" : r.urgency === "alta" ? "Alta" : "Moderada"}
              </Badge>
              <span className="scale-90 origin-left"><PulseLine w={40} /></span>
            </div>
            <div className="text-xs flex items-center gap-1 mb-1" style={{ color: C.muted }}>
              <MapPin size={12} /> {r.city}, {r.province} · {timeAgo(r.createdAt)}
            </div>
            <div className="text-sm" style={{ color: C.paper }}>
              {r.units} unidade{r.units > 1 ? "s" : ""} necessária{r.units > 1 ? "s" : ""}
              {r.notes ? `. ${r.notes}` : ""}
            </div>
            <div className="text-xs mt-1.5" style={{ color: C.green }}>
              {matches.length} doador{matches.length !== 1 ? "es" : ""} compatíve{matches.length !== 1 ? "is" : ""} na província
            </div>
            <div className="text-[11px] mt-1.5 flex items-center gap-1" style={{ color: verifiedInstitution ? C.green : C.faint }}>
              {verifiedInstitution
                ? <><ShieldCheck size={11} /> Publicado por {verifiedInstitution}, instituição verificada pela Mainga</>
                : "Publicado por um particular ou instituição ainda não verificada. Confirme com o hospital antes de se deslocar."}
            </div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0">
          <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap justify-end">
            <a href={`tel:${r.contactPhone}`} title="Ligar directamente">
              <Btn variant="subtle" icon={Phone}>Ligar</Btn>
            </a>
            <a href={whatsappLink(r.contactPhone, `Olá! Vi o pedido de ${r.bloodType} para ${r.place} na Mainga. Sou compatível e quero ajudar.`)} target="_blank" rel="noopener noreferrer">
              <Btn variant="gold" icon={MessageCircle}>Contactar</Btn>
            </a>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${r.place}, ${r.city}, ${r.province}, Angola`)}`}
              target="_blank"
              rel="noopener noreferrer"
              title="Abrir no Google Maps"
            >
              <Btn variant="subtle" icon={MapPin}>Como chegar</Btn>
            </a>
            <button
              type="button"
              onClick={flag}
              title="Sinalizar como suspeito"
              aria-label="Sinalizar este pedido como suspeito"
              className="p-2.5 rounded-lg transition-colors"
              style={{
                border: `1px solid ${C.line}`,
                color: reported ? C.gold : C.muted,
                background: "transparent",
              }}
            >
              <Flag size={15} strokeWidth={2.4} fill={reported ? C.gold : "none"} />
            </button>
            {isOwner && (
              <Btn variant="ghost" icon={Check} onClick={onClose}>Resolvido</Btn>
            )}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={() => shareRequest(shareText)}
        className="mt-4 w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-bold transition-transform active:scale-[0.99]"
        style={{ background: C.greenSoft, color: C.green, border: `1px solid ${C.green}` }}
      >
        <Send size={15} /> Partilhar no WhatsApp: quem partilha ajuda a encontrar um doador
      </button>
    </div>
  );
}

/* ---------- PROCURAR ---------- */
/* coordenadas aproximadas (capital de cada província) */
const PROVINCE_COORDS = {
  "Luanda": [-8.8368, 13.2343],
  "Bengo": [-8.6015, 13.6763],
  "Icolo e Bengo": [-9.2739, 13.6811],
  "Cuanza Norte": [-9.2975, 14.9144],
  "Cuanza Sul": [-11.2061, 13.8437],
  "Malanje": [-9.5402, 16.3410],
  "Lunda Norte": [-7.3961, 20.8322],
  "Lunda Sul": [-9.6647, 20.3911],
  "Benguela": [-12.5763, 13.4055],
  "Huambo": [-12.7761, 15.7392],
  "Bié": [-12.3833, 16.9333],
  "Moxico": [-11.7833, 19.9167],
  "Moxico Leste": [-11.5000, 22.5000],
  "Cuando": [-15.5000, 20.0000],
  "Cuando Cubango": [-14.6585, 17.6910],
  "Namibe": [-15.1961, 12.1522],
  "Huíla": [-14.9177, 13.4925],
  "Cunene": [-17.0672, 15.7278],
  "Cabinda": [-5.5500, 12.2000],
  "Zaire": [-6.2686, 14.2494],
  "Uíge": [-7.6087, 15.0611],
};

/* encontra a província mais próxima de uma coordenada (distância em linha recta) */
function findNearestProvince(lat, lng) {
  let best = null;
  let bestDist = Infinity;
  for (const [prov, [plat, plng]] of Object.entries(PROVINCE_COORDS)) {
    const d = Math.hypot(lat - plat, lng - plng);
    if (d < bestDist) {
      bestDist = d;
      best = prov;
    }
  }
  return best;
}

/* botão "usar a minha localização actual", tal como nas apps de táxi */
function UseMyLocationButton({ onFound, showToast }) {
  const [loading, setLoading] = useState(false);
  const handleClick = () => {
    if (!navigator.geolocation) {
      showToast?.("O seu navegador não suporta localização.", "garnet");
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const prov = findNearestProvince(pos.coords.latitude, pos.coords.longitude);
        setLoading(false);
        if (prov) {
          onFound(prov);
          showToast?.(`Localização detectada: ${prov}`);
        } else {
          showToast?.("Não foi possível determinar a província.", "garnet");
        }
      },
      () => {
        setLoading(false);
        showToast?.("Não foi possível aceder à localização. Verifique as permissões.", "garnet");
      }
    );
  };
  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      className="text-xs font-semibold flex items-center gap-1.5 mb-3"
      style={{ color: C.gold }}
    >
      <MapPin size={13} />
      {loading ? "A localizar…" : "Usar a minha localização actual?"}
    </button>
  );
}

/* um hospital de referência por província. Nomes confirmados onde encontrados
   (Wikipedia: "List of hospitals in Angola"); o resto usa um nome genérico
   provincial até termos confirmação oficial do Ministério da Saúde */
/* lista de hospitais: vários por província onde há confirmação real (Wikipedia:
   "List of hospitals in Angola" / "Healthcare in Angola"); pequeno desvio de
   coordenadas para não sobrepor marcadores na mesma cidade */
const HOSPITALS = [
  { name: "Hospital Municipal Do Ambriz", province: "Bengo", municipio: "Administração Municipal Do Ambriz" },
  { name: "Hospital Municipal Do Bula Atumba", province: "Bengo", municipio: "Administração Municipal Do Bula Atumba" },
  { name: "Hospital Municipal Do Caxito", province: "Bengo", municipio: "Administração Municipal Do Dande" },
  { name: "Hospital Municipal Do Dande", province: "Bengo", municipio: "Administração Municipal Do Dande" },
  { name: "Hospital Municipal Do Muxaluando", province: "Bengo", municipio: "Administração Municipal Do Muxaluando" },
  { name: "Hospital Municipal Do Pango Aluquém", province: "Bengo", municipio: "Administração Municipal Do Pango Aluquém" },
  { name: "Hospital Regional Do Quibaxe", province: "Bengo", municipio: "Administração Municipal Do Quibaxe" },
  { name: "Hospital Geral Da Barra Do Dande", province: "Bengo", municipio: "Hospital Geral Da Barra Do Dande" },
  { name: "Hospital Geral Do Bengo Reverendo Guilherme Pereira Inglês", province: "Bengo", municipio: "Hospital Geral Do Bengo «Reverendo Guilherme Pereira Inglês»" },
  { name: "Hospital Geral Do Bula Atumba", province: "Bengo", municipio: "Hospital Geral Do Bula Atumba" },
  { name: "Hospital Provincial Do Bengo", province: "Bengo", municipio: "Hospital Provincial Do Bengo" },
  { name: "Hospital Municipal Da Baía Farta", province: "Benguela", municipio: "Administração Municipal Da Baía Farta" },
  { name: "Hospital Da Catumbela", province: "Benguela", municipio: "Administração Municipal Da Catumbela" },
  { name: "Hospital Municipal Da Catumbela", province: "Benguela", municipio: "Administração Municipal Da Catumbela" },
  { name: "Hospital Municipal Da Ganda", province: "Benguela", municipio: "Administração Municipal Da Ganda" },
  { name: "Hospital Municipal Cdte Jika Cme", province: "Benguela", municipio: "Administração Municipal De Benguela" },
  { name: "Hospital Municipal De Benguela", province: "Benguela", municipio: "Administração Municipal De Benguela" },
  { name: "Hospital Municipal Do Balombo", province: "Benguela", municipio: "Administração Municipal Do Balombo" },
  { name: "Hospital Municipal Do Bocoio", province: "Benguela", municipio: "Administração Municipal Do Bocoio" },
  { name: "Hospital Municipal Do Caimbambo", province: "Benguela", municipio: "Administração Municipal Do Caimbambo" },
  { name: "Hospital Municipal Do Chongorói", province: "Benguela", municipio: "Administração Municipal Do Chongorói" },
  { name: "Hospital Municipal Do Cubal", province: "Benguela", municipio: "Administração Municipal Do Cubal" },
  { name: "Hospital Municipal Missionario Do Cubal", province: "Benguela", municipio: "Administração Municipal Do Cubal" },
  { name: "Hospital Central Do Dombe Grande", province: "Benguela", municipio: "Administração Municipal Do Dombe Grande" },
  { name: "Hospital Municipal Do Lobito Cme", province: "Benguela", municipio: "Administração Municipal Do Lobito" },
  { name: "Hospital Pediátrico De Benguela", province: "Benguela", municipio: "Hospital Provincial De Benguela" },
  { name: "Hospital Provincial De Benguela", province: "Benguela", municipio: "Hospital Provincial De Benguela" },
  { name: "Hospital Municipal Do Lobito-Maternidade", province: "Benguela", municipio: "Hospital Regional Do Lobito" },
  { name: "Hospital Pediátrico Do Lobito", province: "Benguela", municipio: "Hospital Regional Do Lobito" },
  { name: "Hospital Regional Do Lobito", province: "Benguela", municipio: "Hospital Regional Do Lobito" },
  { name: "Hospital Do Andulo", province: "Bié", municipio: "Administração Municipal Do Andulo" },
  { name: "Hospital Do Chicumbi", province: "Bié", municipio: "Administração Municipal Do Andulo" },
  { name: "Hospital Do Chilesso", province: "Bié", municipio: "Administração Municipal Do Andulo" },
  { name: "Hospital Municipal De Camacupa", province: "Bié", municipio: "Administração Municipal Do Camacupa" },
  { name: "Hospital De Chissamba", province: "Bié", municipio: "Administração Municipal Do Catabola" },
  { name: "Hospital Municipal Do Catabola", province: "Bié", municipio: "Administração Municipal Do Catabola" },
  { name: "Hospital Municipal Do Chinguar", province: "Bié", municipio: "Administração Municipal Do Chinguar" },
  { name: "Hospital Municipal De Chitembo", province: "Bié", municipio: "Administração Municipal Do Chitembo" },
  { name: "Hospital Regional Do Cuemba", province: "Bié", municipio: "Administração Municipal Do Cuemba" },
  { name: "Hospital De Camundongo", province: "Bié", municipio: "Administração Municipal Do Cuito" },
  { name: "Hospital Municipal Do Cuito", province: "Bié", municipio: "Administração Municipal Do Cuito" },
  { name: "Hospital Sanatório Do Cuito", province: "Bié", municipio: "Administração Municipal Do Cuito" },
  { name: "Hospital Municipal Do Cunhinga", province: "Bié", municipio: "Administração Municipal Do Cunhinga" },
  { name: "Hospital Sanatório Do Cunhinga", province: "Bié", municipio: "Administração Municipal Do Cunhinga" },
  { name: "Hospital De Catota", province: "Bié", municipio: "Administração Municipal Do Mumbué" },
  { name: "Hospital Municipal De Nharêa", province: "Bié", municipio: "Administração Municipal Do Nharêa" },
  { name: "Hospital Regional Mártires Do Cuito", province: "Bié", municipio: "Governo Provincial Do Bié" },
  { name: "Hospital Provincial Do Bié", province: "Bié", municipio: "Hospital Provincial Do Bié" },
  { name: "Hospital Regional Do Belize", province: "Cabinda", municipio: "Administração Municipal De Belize" },
  { name: "Hospital Municipal De Buco Zau", province: "Cabinda", municipio: "Administração Municipal De Buco Zau" },
  { name: "Hospital Regional Norte De Buco Zau", province: "Cabinda", municipio: "Administração Municipal De Buco Zau" },
  { name: "Hospital Municipal De Cacongo", province: "Cabinda", municipio: "Administração Municipal Do Cacongo" },
  { name: "Hospital Municipal Do Chinga Cabinda", province: "Cabinda", municipio: "Administração Municipal Do Liambo" },
  { name: "Hospital Central De Cabinda", province: "Cabinda", municipio: "Hospital Central De Cabinda (H.C.C)" },
  { name: "Hospital Provincial De Cabinda", province: "Cabinda", municipio: "Hospital Provincial De Cabinda" },
  { name: "Hospital De Santa Catarina Cabinda", province: "Cabinda", municipio: "Hospital Santa Catarina" },
  { name: "Hospital Primeiro De Maio/Cabinda", province: "Cabinda", municipio: "Maternidade Provincial De Cabinda" },
  { name: "Hospital Municipal De Dirico", province: "Cuando", municipio: "Administração Municipal De Dirico" },
  { name: "Hospital Municipal De Mavinga", province: "Cuando", municipio: "Administração Municipal De Mavinga" },
  { name: "Hospital Do Cuito-Cuanaval/C.Cubango", province: "Cuando Cubango", municipio: "Cuito Cuanavale" },
  { name: "Hospital Municipal Do Rivungo", province: "Cuando", municipio: "Administração Municipal Do Rivungo" },
  { name: "Hospital Materno-Infantil Do Samba Cajú", province: "Cuanza Norte", municipio: "Administração Municipal De Samba Cajú" },
  { name: "Hospital Municipal De Samba Cajú", province: "Cuanza Norte", municipio: "Administração Municipal De Samba Cajú" },
  { name: "Hospital Municipal Do Ambaca", province: "Cuanza Norte", municipio: "Administração Municipal Do Ambaca" },
  { name: "Hospital Provincial De Camabatela", province: "Cuanza Norte", municipio: "Administração Municipal Do Ambaca" },
  { name: "Hospital Municipal Do Dondo", province: "Cuanza Norte", municipio: "Administração Municipal Do Cambambe" },
  { name: "Hospital Municipal Do Cazengo", province: "Cuanza Norte", municipio: "Administração Municipal Do Cazengo" },
  { name: "Hospital Municipal De Golungo Alto", province: "Cuanza Norte", municipio: "Administração Municipal Do Golungo Alto" },
  { name: "Hospital Municipal Materno-Infantil Do Golungo Alto", province: "Cuanza Norte", municipio: "Administração Municipal Do Golungo Alto" },
  { name: "Hospital Municipal Do Lucala", province: "Cuanza Norte", municipio: "Administração Municipal Do Lucala" },
  { name: "Hospital Municipal Materno-Infantil Do Lucala", province: "Cuanza Norte", municipio: "Administração Municipal Do Lucala" },
  { name: "Hospital Municipal Do Ngonguembo", province: "Cuanza Norte", municipio: "Administração Municipal Do Ngonguembo" },
  { name: "Hospital Regional Do Quiculungo", province: "Cuanza Norte", municipio: "Administração Municipal Do Quiculungo" },
  { name: "Hospital Materno Infantil Do Cuanza Norte", province: "Cuanza Norte", municipio: "Governo Provincial Do Cuanza-Norte" },
  { name: "Hospital Geral Do Cuanza-Norte «Mário Coelho Pinto De Andrade»", province: "Cuanza Norte", municipio: "Hospital Geral Do Cuanza-Norte «Mário Coelho Pinto De Andrade»" },
  { name: "Hospital Provincial Dr.A.Agostinho Neto/Cuanza - Norte", province: "Cuanza Norte", municipio: "Hospital Provincial Do Cuanza-Norte" },
  { name: "Hospital Provincial Sanatório Do Cuanza Norte", province: "Cuanza Norte", municipio: "Hospital Provincial Sanatório Do Cuanza Norte" },
  { name: "Hospital Da Boa Entrada", province: "Cuanza Sul", municipio: "Administração Municipal Da Boa Entrada" },
  { name: "Hospital Da Gabela", province: "Cuanza Sul", municipio: "Administração Municipal Da Gabela" },
  { name: "Hospital De Calulo/C.Sul", province: "Cuanza Sul", municipio: "Administração Municipal De Calulo" },
  { name: "Hospital Municipal Do Cassongue", province: "Cuanza Sul", municipio: "Administração Municipal Do Cassongue" },
  { name: "Hospital Do Conda", province: "Cuanza Sul", municipio: "Administração Municipal Do Conda" },
  { name: "Hospital Municipal Do Ebo", province: "Cuanza Sul", municipio: "Administração Municipal Do Ebo" },
  { name: "Hospital Municipal Do Mussende", province: "Cuanza Sul", municipio: "Administração Municipal Do Mussende" },
  { name: "Hospital Do Porto Amboim", province: "Cuanza Sul", municipio: "Administração Municipal Do Porto Amboim" },
  { name: "Hospital Do Quibala", province: "Cuanza Sul", municipio: "Administração Municipal Do Quibala" },
  { name: "Hospital Municipal Do Quilenda", province: "Cuanza Sul", municipio: "Administração Municipal Do Quilenda" },
  { name: "Hospital Do Seles", province: "Cuanza Sul", municipio: "Administração Municipal Do Seles" },
  { name: "Hospital Municipal Do Sumbe", province: "Cuanza Sul", municipio: "Administração Municipal Do Sumbe" },
  { name: "Hospital Da Cela", province: "Cuanza Sul", municipio: "Administração Municipal Do Waku Kungo" },
  { name: "Hospital Pediátrico Do Cuanza-Sul", province: "Cuanza Sul", municipio: "Governo Provincial Do Cuanza-Sul" },
  { name: "Hospital Geral Do Cuanza-Sul «Comandante Raul Diaz Arguelles»", province: "Cuanza Sul", municipio: "Hospital Geral Do Cuanza-Sul «Comandante Raul Diaz Arguelles»" },
  { name: "Hospital Provincial Do Sumbe/Cuanza - Sul", province: "Cuanza Sul", municipio: "Hospital Provincial Do Cuanza-Sul" },
  { name: "Hospital Municipal De Menongue/Cuando-Cubango", province: "Cuando Cubango", municipio: "Administração Municipal De Menongue" },
  { name: "Hospital Municipal De Nancova/Cubango", province: "Cuando Cubango", municipio: "Administração Municipal De Nancova" },
  { name: "Hospital Municipal Do Calai/C. Cubango", province: "Cuando Cubango", municipio: "Administração Municipal Do Calai" },
  { name: "Hospital Municipal Do Cuangar/C. Cubango", province: "Cuando Cubango", municipio: "Administração Municipal Do Cuangar" },
  { name: "Hospital Municipal Do Cuchi/C.Cubango", province: "Cuando Cubango", municipio: "Administração Municipal Do Cuchi" },
  { name: "Hospital Pediátrico De Menongue", province: "Cuando Cubango", municipio: "Governo Provincial Do Cubango" },
  { name: "Hospital Sanatório De Menongue", province: "Cuando Cubango", municipio: "Governo Provincial Do Cubango" },
  { name: "Hospital Provincial De Menongue/K.Kubango", province: "Cuando Cubango", municipio: "Hospital Provincial Do Cubango" },
  { name: "Hospital Do Cahama", province: "Cunene", municipio: "Administração Municipal Do Cahama" },
  { name: "Hospital Municipal De Cuanhama", province: "Cunene", municipio: "Administração Municipal Do Cuanhama" },
  { name: "Hospital Municipal Do Curoca", province: "Cunene", municipio: "Administração Municipal Do Curoca" },
  { name: "Hospital Municipal Do Cuvelai", province: "Cunene", municipio: "Administração Municipal Do Cuvelai" },
  { name: "Hospital Da Missão Catolica Do Chiulo", province: "Cunene", municipio: "Administração Municipal Do Humbe" },
  { name: "Hospital Municipal Do Namacunde", province: "Cunene", municipio: "Administração Municipal Do Namacunde" },
  { name: "Hospital De Xangongo", province: "Cunene", municipio: "Administração Municipal Do Ombadja" },
  { name: "Hospital Geral Do Cunene «General Simione Mucune»", province: "Cunene", municipio: "Hospital Geral Do Cunene «General Simione Mucune»" },
  { name: "Hospital Provincial De Onjiva/Kunene", province: "Cunene", municipio: "Hospital Provincial Do Cunene" },
  { name: "Complexo Hospitalar De Doenças Cardiopulmonares Cardeal Dom Alexandre Do Nascimento", province: "Luanda", municipio: "Complexo Hospitalar De Doenças Cardiopulmonares Cardeal Dom Alexandre Do Nascimento" },
  { name: "Hospital Militar De Cabinda", province: "Cabinda", municipio: "Cabinda" },
  { name: "Hospital Militar Regional Do Huambo", province: "Huambo", municipio: "Huambo" },
  { name: "Hospital Militar Regional Do Lubango", province: "Huíla", municipio: "Lubango" },
  { name: "Hospital Américo Boavida", province: "Luanda", municipio: "Hospital Americo Boavida" },
  { name: "Hospital De Medicina E Reabilitação Física", province: "Luanda", municipio: "Hospital De Medicina E Reabilitação Física" },
  { name: "Hospital Do Prenda", province: "Luanda", municipio: "Hospital Do Prenda" },
  { name: "Hospital Dr. Walter Strangway", province: "Luanda", municipio: "Hospital Dr. Walter Strangway" },
  { name: "Hospital Geral Especializado Augusto N'Gangula", province: "Luanda", municipio: "Hospital Geral Especializado Augusto Ngangula" },
  { name: "Hospital Josina Machel", province: "Luanda", municipio: "Hospital Josina Machel" },
  { name: "Hospital Materno-Infantil Do Camama «Manuel Pedro Azancot De Menezes».", province: "Luanda", municipio: "Hospital Materno-Infantil Do Camama Manuel Pedro Azancot De Menezes (Hmic)" },
  { name: "Hospital Militar Principal", province: "Luanda", municipio: "Hospital Militar Principal" },
  { name: "Hospital Neves Bendinha", province: "Luanda", municipio: "Hospital Neves Bendinha" },
  { name: "Hospital Pediátrico De Luanda-David Bernardino", province: "Luanda", municipio: "Hospital Pediátrico De Luanda - David Bernardino" },
  { name: "Hospital Psiquiatrico De Luanda", province: "Luanda", municipio: "Hospital Psiquiátrico" },
  { name: "Hospital Municipal De Chicala Choloanga", province: "Huambo", municipio: "Administração Municipal De Chicala Choloanga" },
  { name: "Hospital Municipal Do Alto Hama", province: "Huambo", municipio: "Administração Municipal Do Alto Hama" },
  { name: "Hospital Municipal Do Bailundo", province: "Huambo", municipio: "Administração Municipal Do Bailundo" },
  { name: "Hospital Municipal Da Caála", province: "Huambo", municipio: "Administração Municipal Do Caála" },
  { name: "Hospital Municipal Do Catchiungo", province: "Huambo", municipio: "Administração Municipal Do Cachiungo" },
  { name: "Hospital Municipal Do Chinjenje", province: "Huambo", municipio: "Administração Municipal Do Chinjenje" },
  { name: "Hospital Municipal Do Ecunha", province: "Huambo", municipio: "Administração Municipal Do Ecunha" },
  { name: "Hospital Materno Infantil Da Mineira", province: "Huambo", municipio: "Administração Municipal Do Huambo" },
  { name: "Hospital Municipal Casseque", province: "Huambo", municipio: "Administração Municipal Do Huambo" },
  { name: "Hospital Municipal Do Huambo", province: "Huambo", municipio: "Administração Municipal Do Huambo" },
  { name: "Hospital Municipal De Londuimbali", province: "Huambo", municipio: "Administração Municipal Do Londuimbali" },
  { name: "Hospital Municipal Do Longonjo", province: "Huambo", municipio: "Administração Municipal Do Longonjo" },
  { name: "Hospital Municipal Do Mungo", province: "Huambo", municipio: "Administração Municipal Do Mungo" },
  { name: "Hospital Municipal Do Ucuma", province: "Huambo", municipio: "Administração Municipal Do Ucuma" },
  { name: "Hospital Provincial Do Huambo", province: "Huambo", municipio: "Hospital Provincial Do Huambo" },
  { name: "Hospital Sanatório Do Huambo", province: "Huambo", municipio: "Hospital Sanatório Do Huambo" },
  { name: "Hospital Municipal Da Chibia", province: "Huíla", municipio: "Administração Municipal Da Chibia" },
  { name: "Hospital Municipal Da Humpata", province: "Huíla", municipio: "Administração Municipal Da Humpata" },
  { name: "Hospital Municipal Da Jamba Mineira", province: "Huíla", municipio: "Administração Municipal Da Jamba Mineira" },
  { name: "Hospital Municipal Da Matala", province: "Huíla", municipio: "Administração Municipal Da Matala" },
  { name: "Hospital Municipal Da Palanca", province: "Huíla", municipio: "Administração Municipal Da Palanca" },
  { name: "Hospital Municipal Da Caconda", province: "Huíla", municipio: "Administração Municipal De Caconda" },
  { name: "Hospital Municipal Da Cacula", province: "Huíla", municipio: "Administração Municipal De Cacula" },
  { name: "Hospital Municipal Da Chicomba", province: "Huíla", municipio: "Administração Municipal De Chicomba" },
  { name: "Hospital Municipal Do Chipindo", province: "Huíla", municipio: "Administração Municipal De Chipindo" },
  { name: "Hospital Municipal Do Cuvango", province: "Huíla", municipio: "Administração Municipal De Cuvango" },
  { name: "Hospital Municipal Do Quilengues", province: "Huíla", municipio: "Administração Municipal De Quilengues" },
  { name: "Hospital Municipal De Quipungo", province: "Huíla", municipio: "Administração Municipal De Quipungo" },
  { name: "Hospital De Capelongo", province: "Huíla", municipio: "Administração Municipal Do Capelongo" },
  { name: "Hospital Municipal Dos Gambos", province: "Huíla", municipio: "Administração Municipal Do Gambos" },
  { name: "Hospital Municipal Do Toco", province: "Huíla", municipio: "Administração Municipal Do Hoque" },
  { name: "Hospital Municipal Da Centralidade Da Quilemba", province: "Huíla", municipio: "Administração Municipal Do Lubango" },
  { name: "Hospital Municipal Da Eyva Do Lubango", province: "Huíla", municipio: "Administração Municipal Do Lubango" },
  { name: "Hospital Municipal Da Machiqueira", province: "Huíla", municipio: "Administração Municipal Do Lubango" },
  { name: "Hospital Municipal Do Lubango Maria Olga Chaves", province: "Huíla", municipio: "Administração Municipal Do Lubango" },
  { name: "Hospital Pediátrico Pioneiro Zeca/Huíla", province: "Huíla", municipio: "Governo Provincial Da Huíla" },
  { name: "Hospital Psiquiatrico Da Huíla", province: "Huíla", municipio: "Governo Provincial Da Huíla" },
  { name: "Hospital Sanatório Do Lubango", province: "Huíla", municipio: "Governo Provincial Da Huíla" },
  { name: "Hospital De Kaluquembe/Huíla", province: "Huíla", municipio: "Hospital De Caluquembe" },
  { name: "Hospital Provincial Dr.António A.Neto/Huíla", province: "Huíla", municipio: "Hospital Provincial Da Huíla" },
  { name: "Hospital Municipal De Quiçama", province: "Icolo e Bengo", municipio: "Administração Municipal Da Quiçama" },
  { name: "Hospital Municipal De Catete", province: "Icolo e Bengo", municipio: "Administração Municipal De Catete" },
  { name: "Hospital Municipal De Cacuaco", province: "Luanda", municipio: "Administração Municipal De Cacuaco" },
  { name: "Hospital Municipal De Viana", province: "Luanda", municipio: "Administração Municipal De Viana" },
  { name: "Hospital Municipal De Cazenga", province: "Luanda", municipio: "Administração Municipal Do Cazenga" },
  { name: "Hospital Municipal De Sambizanga", province: "Luanda", municipio: "Administração Municipal Do Hoji Ya Henda" },
  { name: "Hospital Municipal De Capalanga-Viana", province: "Luanda", municipio: "Administração Municipal Do Mulenvos" },
  { name: "Hospital Materno Infantil Do Ximbicato", province: "Luanda", municipio: "Administração Municipal Do Talatona" },
  { name: "Hospital Municipal De Talatona", province: "Luanda", municipio: "Administração Municipal Do Talatona" },
  { name: "Hospital Municipal Do Talatona", province: "Luanda", municipio: "Administração Municipal Do Talatona" },
  { name: "Hospital Divina Providência", province: "Luanda", municipio: "Gabinete Provincial De Saúde De Luanda" },
  { name: "Hospital Kilamba Kiaxi", province: "Luanda", municipio: "Hospital Do Kilamba Kiaxi" },
  { name: "Hospital Dos Cajueiros Do Cazenga\Luanda", province: "Luanda", municipio: "Hospital Dos Cajueiros Do Cazenga" },
  { name: "Hospital Dos Queimados «Presidente Julius Nyerere»", province: "Luanda", municipio: "Hospital Dos Queimados «Presidente Julius Nyerere»" },
  { name: "Hospital Geral De Cacuaco Heróis Do Kifangondo", province: "Luanda", municipio: "Hospital Geral De Cacuaco «Heróis Do Kifangondo»" },
  { name: "Hospital Geral De Luanda-Camama", province: "Luanda", municipio: "Hospital Geral De Luanda-Camama" },
  { name: "Hospital Geral De Viana «Bispo Emílio Júlio Miguel De Carvalho»", province: "Luanda", municipio: "Hospital Geral De Viana «Bispo Emílio Júlio Miguel De Carvalho»" },
  { name: "Hospital Pedro Maria Tonha «Pedalé»", province: "Luanda", municipio: "Hospital Pedro Maria Tonha «Pedalé»" },
  { name: "Hospital Municipal Do Cambulo", province: "Lunda Norte", municipio: "Administração Municipal Do Cambulo" },
  { name: "Hospital Sanatório Do Nzage", province: "Lunda Norte", municipio: "Administração Municipal Do Cambulo" },
  { name: "Hospital Municipal Do Caungula", province: "Lunda Norte", municipio: "Administração Municipal Do Caungula" },
  { name: "Hospital Municipal Do Chitato", province: "Lunda Norte", municipio: "Administração Municipal Do Chitato" },
  { name: "Hospital Municipal Do Cuango", province: "Lunda Norte", municipio: "Administração Municipal Do Cuango" },
  { name: "Hospital Municipal Do Cambimbi", province: "Lunda Norte", municipio: "Administração Municipal Do Lucapa" },
  { name: "Hospital Municipal Do Lucapa", province: "Lunda Norte", municipio: "Administração Municipal Do Lucapa" },
  { name: "Hospital Municipal Do Xá Muteba", province: "Lunda Norte", municipio: "Administração Municipal Do Xá Muteba" },
  { name: "Hospital De Calonda/L.Norte", province: "Lunda Norte", municipio: "Governo Provincial Da Lunda-Norte" },
  { name: "Hospital De Cassaguidi/L.Norte", province: "Lunda Norte", municipio: "Governo Provincial Da Lunda-Norte" },
  { name: "Hospital Geral Do Dundo Nova Centralidade", province: "Lunda Norte", municipio: "Governo Provincial Da Lunda-Norte" },
  { name: "Hospital Municipal De Cafunfo/L.Norte", province: "Lunda Norte", municipio: "Governo Provincial Da Lunda-Norte" },
  { name: "Hospital Municipal Do Nzagi/L.Norte", province: "Lunda Norte", municipio: "Governo Provincial Da Lunda-Norte" },
  { name: "Hospital Provincial Materno Infantil Ln", province: "Lunda Norte", municipio: "Governo Provincial Da Lunda-Norte" },
  { name: "Hospital Sanatório Provincial Da Lunda Norte", province: "Lunda Norte", municipio: "Governo Provincial Da Lunda-Norte" },
  { name: "Hospital Provincial Da Lunda-Norte", province: "Lunda Norte", municipio: "Hospital Provincial Da Lunda-Norte" },
  { name: "Hospital Municipal Do Cacolo", province: "Lunda Sul", municipio: "Administração Municipal Do Cacolo" },
  { name: "Hospital Psiquiátrico Do Saurimo", province: "Lunda Sul", municipio: "Administração Municipal Do Cassengo" },
  { name: "Hospital Municipal Do Dala", province: "Lunda Sul", municipio: "Administração Municipal Do Dala" },
  { name: "Hospital Municipal Do Muconda", province: "Lunda Sul", municipio: "Administração Municipal Do Muconda" },
  { name: "Hospital Municipal Do Saurimo", province: "Lunda Sul", municipio: "Administração Municipal Do Saurimo" },
  { name: "Hospital Pediátrico Da Lunda Sul", province: "Lunda Sul", municipio: "Gabinete Provincial De Saúde Da Lunda Sul" },
  { name: "Hospital Maternidade Provincial Da Lunda Sul", province: "Lunda Sul", municipio: "Hospital Maternidade Provincial Da Lunda Sul" },
  { name: "Hospital Provincial Da Lunda-Sul", province: "Lunda Sul", municipio: "Hospital Provincial Da Lunda-Sul" },
  { name: "Hospital Sanatório Do Saurimo", province: "Lunda Sul", municipio: "Hospital Sanatório Da Lunda-Sul" },
  { name: "Hospital Municipal De Caculama", province: "Malanje", municipio: "Administração Municipal De Caculama" },
  { name: "Hospital Municipal Do Cacuso", province: "Malanje", municipio: "Administração Municipal Do Cacuso" },
  { name: "Hospital Municipal Do Cahombo", province: "Malanje", municipio: "Administração Municipal Do Cahombo" },
  { name: "Hospital Municipal Do Calandula", province: "Malanje", municipio: "Administração Municipal Do Calandula" },
  { name: "Hospital Municipal Do Cambundi Catembo", province: "Malanje", municipio: "Administração Municipal Do Cambundi Catembo" },
  { name: "Hospital Municipal De Cangandala/Malanje", province: "Malanje", municipio: "Administração Municipal Do Cangandala" },
  { name: "Hospital Municipal Do Cangandala", province: "Malanje", municipio: "Administração Municipal Do Cangandala" },
  { name: "Hospital Municipal Do Kiwaba Nzoji", province: "Malanje", municipio: "Administração Municipal Do Kiwaba Nzoji" },
  { name: "Hospital Municipal Do Kunda Dya Baze", province: "Malanje", municipio: "Administração Municipal Do Kunda Dya Baze" },
  { name: "Hospital Municipal Do Luquembo", province: "Malanje", municipio: "Administração Municipal Do Luquembo" },
  { name: "Hospital Municipal Do Marimba", province: "Malanje", municipio: "Administração Municipal Do Marimba" },
  { name: "Hospital Municipal Do Massango", province: "Malanje", municipio: "Administração Municipal Do Massango" },
  { name: "Hospital Municipal Do Quela", province: "Malanje", municipio: "Administração Municipal Do Quela" },
  { name: "Hospital Municipal De Malanje", province: "Malanje", municipio: "Administração Municipal Do Quêssua" },
  { name: "Hospital Municipal Do Quirima", province: "Malanje", municipio: "Administração Municipal Do Quirima" },
  { name: "Hospital Materno Infantil De Malanje", province: "Malanje", municipio: "Governo Provincial De Malanje" },
  { name: "Hospital Provincial De Malanje", province: "Malanje", municipio: "Hospital Provincial De Malanje" },
  { name: "Hospital Provincial Materno Infantil/Malanje", province: "Malanje", municipio: "Hospital Provincial Materno Infantil/Malanje" },
  { name: "Hospital Sanatório De Malanje", province: "Malanje", municipio: "Hospital Sanatório De Malanje" },
  { name: "Hospital Municipal De Camanongue/Moxico", province: "Moxico", municipio: "Administração Municipal De Camanongue" },
  { name: "Hospital Municipal Dos Luchazes Moxico", province: "Moxico", municipio: "Administração Municipal De Cangamba" },
  { name: "Hospital Municipal De Bundas", province: "Moxico", municipio: "Administração Municipal De Lumbala Nguimbo" },
  { name: "Hospital Municipal Do Leua/Moxico", province: "Moxico", municipio: "Administração Municipal Do Léua" },
  { name: "Hospital Municipal Do Moxico", province: "Moxico", municipio: "Administração Municipal Do Luena" },
  { name: "Hospital Geral Do Moxico", province: "Moxico", municipio: "Hospital Geral Do Moxico" },
  { name: "Hospital Municipal De Cameia", province: "Moxico Leste", municipio: "Administração Municipal Da Cameia" },
  { name: "Hospital Municipal Do Cazombo/Moxico Leste", province: "Moxico Leste", municipio: "Administração Municipal Do Cazombo" },
  { name: "Hospital Municipal Do Luacano", province: "Moxico Leste", municipio: "Administração Municipal Do Luacano" },
  { name: "Hospital Municipal Do Luacano/Moxico - Leste", province: "Moxico Leste", municipio: "Administração Municipal Do Luacano" },
  { name: "Hospital Municipal Do Luau/Moxico", province: "Moxico Leste", municipio: "Administração Municipal Do Luau" },
  { name: "Hospital Municipal Da Bibala", province: "Namibe", municipio: "Administração Municipal Da Bibala" },
  { name: "Hospital Municipal Do Camucuio", province: "Namibe", municipio: "Administração Municipal Do Camucuio" },
  { name: "Hospital Municipal De Moçamedes", province: "Namibe", municipio: "Administração Municipal Do Moçâmedes" },
  { name: "Hospital De Sacumar/Namibe", province: "Namibe", municipio: "Administração Municipal Do Sacomar" },
  { name: "Hospital Municipal Do Tômbwa", province: "Namibe", municipio: "Administração Municipal Do Tômbwa" },
  { name: "Hospital Municipal Do Virei", province: "Namibe", municipio: "Administração Municipal Do Virei" },
  { name: "Hospital Provincial Do Namibe", province: "Namibe", municipio: "Hospital Provincial Do Namibe" },
  { name: "Hospital Provincial Materno-Infantil «Liepey»", province: "Namibe", municipio: "Hospital Provincial Materno-Infantil «Liepey»" },
  { name: "Hospital Sanatório Do Namibe", province: "Namibe", municipio: "Hospital Sanatório Do Namibe" },
  { name: "Hospital Materno Infantil Rainha Santa Da Damba", province: "Uíge", municipio: "Administração Municipal Da Damba" },
  { name: "Hospital Municipal Da Damba", province: "Uíge", municipio: "Administração Municipal Da Damba" },
  { name: "Hospital Municipal Dos Buengas", province: "Uíge", municipio: "Administração Municipal Da Nova Esperança" },
  { name: "Hospital Municipal Maquela Do Zombo/Uíge", province: "Uíge", municipio: "Administração Municipal De Maquela Do Zombo" },
  { name: "Hospital Municipal Do Mucaba", province: "Uíge", municipio: "Administração Municipal De Mucaba" },
  { name: "Hospital Municipal Do Quimbele", province: "Uíge", municipio: "Administração Municipal De Quimbele" },
  { name: "Hospital Municipal De Sanza Pombo/Uíge", province: "Uíge", municipio: "Administração Municipal De Sanza Pombo" },
  { name: "Hospital Municipal Do Bembe", province: "Uíge", municipio: "Administração Municipal Do Bembe" },
  { name: "Hospital Municipal Do Bungo", province: "Uíge", municipio: "Administração Municipal Do Bungo" },
  { name: "Hospital Do Negage/Uíge", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Hospital Municipal Do Puri", province: "Uíge", municipio: "Administração Municipal Do Puri" },
  { name: "Hospital Municipal Do Songo", province: "Uíge", municipio: "Administração Municipal Do Songo" },
  { name: "Hospital Do Catapa", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Hospital Municipal Do Uíge", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Hospital Sanatório Do Uíge", province: "Uíge", municipio: "Gabinete Provincial De Saúde Do Uíge" },
  { name: "Hospital Provincial Do Uíge", province: "Uíge", municipio: "Hospital Provincial Do Uíge" },
  { name: "Hospital Municipal De Mbanza Congo", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
  { name: "Hospital Municipal Materno-Infantil De Mbanza Kongo", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
  { name: "Hospital Municipal Do Cuimba", province: "Zaire", municipio: "Administração Municipal Do Cuimba" },
  { name: "Hospital Municipal Do Noqui", province: "Zaire", municipio: "Administração Municipal Do Nóqui" },
  { name: "Hospital Do Nzeto/Zaire", province: "Zaire", municipio: "Administração Municipal Do Nzeto" },
  { name: "Hospital Do Soyo", province: "Zaire", municipio: "Administração Municipal Do Soyo" },
  { name: "Hospital Municipal Do Tomboco", province: "Zaire", municipio: "Administração Municipal Do Tomboco" },
  { name: "Hospital Provincial Do Zaire", province: "Zaire", municipio: "Hospital Provincial Do Zaire" },
  { name: "Centro De Saúde Materno-Infantil Do Chongorói", province: "Benguela", municipio: "Administração Municipal Do Chongorói" },
  { name: "Centro De Saúde Da Chicala", province: "Bié", municipio: "Administração Municipal Do Chicala" },
  { name: "Centro De Saúde Da Centralidade Do Cuíto", province: "Bié", municipio: "Administração Municipal Do Cuito" },
  { name: "Centro De Saúde Do Catemo", province: "Bié", municipio: "Administração Municipal Do Cuito" },
  { name: "Centro De Saúde Do Trumba Município Do Cuíto", province: "Bié", municipio: "Administração Municipal Do Cuito" },
  { name: "Centro Materno Infantil De Camacupa/Bié", province: "Bié", municipio: "Governo Provincial Do Bié" },
  { name: "Centro Materno Infantil Do Andulo/Bié", province: "Bié", municipio: "Governo Provincial Do Bié" },
  { name: "Centro Materno Infantil Do Chinguar/Bié", province: "Bié", municipio: "Governo Provincial Do Bié" },
  { name: "Centro Materno Infantil Do Cuito/Bié", province: "Bié", municipio: "Governo Provincial Do Bié" },
  { name: "Centro Materno Infantil Do Cunje/Bié", province: "Bié", municipio: "Governo Provincial Do Bié" },
  { name: "Centro Ortopédico E De Reabilitação Física Do Bié", province: "Bié", municipio: "Governo Provincial Do Bié" },
  { name: "Centro De Saúde De Referência Do Macoco 4 De Fevereiro", province: "Cabinda", municipio: "Administração Municipal De Cabinda" },
  { name: "Centro De Saúde De Massabi", province: "Cabinda", municipio: "Administração Municipal Do Massabi" },
  { name: "Centro Ortopédico De Menongue/C.Cubango", province: "Cuando Cubango", municipio: "Governo Provincial Do Cubango" },
  { name: "Centro De Saúde De Okalwa", province: "Cunene", municipio: "Administração Municipal Do Cafima" },
  { name: "Centro De Saúde De Oshimolo", province: "Cunene", municipio: "Administração Municipal Do Cafima" },
  { name: "Centro De Saúde Do Cavalawa", province: "Cunene", municipio: "Administração Municipal Do Cahama" },
  { name: "Centro De Saúde Do Otchinjau", province: "Cunene", municipio: "Administração Municipal Do Cahama" },
  { name: "Centro De Saúde De Cassueca", province: "Cunene", municipio: "Administração Municipal Do Chissuata" },
  { name: "Centro De Saúde Da Tapela", province: "Cunene", municipio: "Administração Municipal Do Chitado" },
  { name: "Centro De Saúde De Onahumba", province: "Cunene", municipio: "Administração Municipal Do Cuanhama" },
  { name: "Centro De Saúde Da Missão Católica Da Mupa", province: "Cunene", municipio: "Administração Municipal Do Mupa" },
  { name: "Centro De Saúde De Omunda", province: "Cunene", municipio: "Administração Municipal Do Mupa" },
  { name: "Centro De Saúde De Ondobodola", province: "Cunene", municipio: "Administração Municipal Do Naulila" },
  { name: "Centro De Saúde Do Caluheque", province: "Cunene", municipio: "Administração Municipal Do Naulila" },
  { name: "Centro De Saúde De Ohenda", province: "Cunene", municipio: "Administração Municipal Do Nehone" },
  { name: "Centro De Saúde De Omuvandje", province: "Cunene", municipio: "Administração Municipal Do Nehone" },
  { name: "Centro De Saúde Do Evale", province: "Cunene", municipio: "Administração Municipal Do Nehone" },
  { name: "Centro Especializado De Tratamento De Endemias E Pandemias", province: "Luanda", municipio: "Centro Especializado De Tratamento De Endemias E Pandemias (Cetep)" },
  { name: "Centro De Saúde De Referencia Da Matala", province: "Huíla", municipio: "Administração Municipal Da Matala" },
  { name: "Centro De Saúde Da Hupa", province: "Huíla", municipio: "Administração Municipal De Cacula" },
  { name: "Centro De Saúde Do Tchicuaqueia", province: "Huíla", municipio: "Administração Municipal De Cacula" },
  { name: "Centro De Saúde Do Impulo", province: "Huíla", municipio: "Administração Municipal De Quilengues" },
  { name: "Centro De Saúde Do Mulondo", province: "Huíla", municipio: "Administração Municipal Do Capelongo" },
  { name: "Centro De Saúde Da Quihita", province: "Huíla", municipio: "Administração Municipal Do Capunda Cavilongo" },
  { name: "Centro De Saúde Do Tchituto", province: "Huíla", municipio: "Administração Municipal Do Chituto" },
  { name: "Centro De Saúde Do Viti Vivali", province: "Huíla", municipio: "Administração Municipal Do Viti Vivali" },
  { name: "Centro Ortopédico Do Lubango", province: "Huíla", municipio: "Governo Provincial Da Huíla" },
  { name: "Centro De Diagnóstico 4 De Fevereiro", province: "Luanda", municipio: "Administração Municipal Da Ingombota" },
  { name: "Centro De Saúde Do Cassequel", province: "Luanda", municipio: "Administração Municipal Da Maianga" },
  { name: "Centro De Saúde Do Catambor", province: "Luanda", municipio: "Administração Municipal Da Maianga" },
  { name: "Centro De Saúde Do Nível I Alegria", province: "Luanda", municipio: "Administração Municipal Da Maianga" },
  { name: "Centro De Saúde Do Prenda", province: "Luanda", municipio: "Administração Municipal Da Maianga" },
  { name: "Centro De Saúde Do Rocha Pinto", province: "Luanda", municipio: "Administração Municipal Da Maianga" },
  { name: "Centro De Saúde Preventório Infantil", province: "Luanda", municipio: "Administração Municipal Da Maianga" },
  { name: "Centro Materno Infantil Catinton", province: "Luanda", municipio: "Administração Municipal Da Maianga" },
  { name: "Centro Ortopédico Neves Bendinha", province: "Luanda", municipio: "Administração Municipal Da Maianga" },
  { name: "Centro De Saúde De Referência Do Ramiro", province: "Luanda", municipio: "Administração Municipal De Belas" },
  { name: "Centro De Saúde Da Cerâmica", province: "Luanda", municipio: "Administração Municipal De Cacuaco" },
  { name: "Centro De Saúde De Barra Do Bengo", province: "Luanda", municipio: "Administração Municipal De Cacuaco" },
  { name: "Centro De Saúde De Mulenvos De Baixo", province: "Luanda", municipio: "Administração Municipal De Cacuaco" },
  { name: "Centro De Saúde De Referencia De Cacuaco", province: "Luanda", municipio: "Administração Municipal De Cacuaco" },
  { name: "Centro De Saúde De Referencia Do Kicolo", province: "Luanda", municipio: "Administração Municipal De Cacuaco" },
  { name: "Centro De Saúde De Referencia Do Chimbicado", province: "Luanda", municipio: "Administração Municipal Do Camama" },
  { name: "Centro Materno Infantil Do Caxinde", province: "Lunda Norte", municipio: "Administração Municipal Do Dundo" },
  { name: "Centro De Saúde De Tratamento De Tuberculose E Lepra", province: "Moxico", municipio: "Administração Municipal De Lumbala Nguimbo" },
  { name: "Centro De Saúde De Referência De Lutembo", province: "Moxico", municipio: "Administração Municipal De Lutembo" },
  { name: "Centro De Saúde De Referência Do Luvei", province: "Moxico", municipio: "Administração Municipal De Lutembo" },
  { name: "Centro De Saude Do Tempué", province: "Moxico", municipio: "Administração Municipal Do Alto Cuito" },
  { name: "Centro De Saúde Da Nhacalunda", province: "Moxico Leste", municipio: "Administração Municipal Da Cameia" },
  { name: "Centro De Saúde De Chiesso", province: "Moxico Leste", municipio: "Administração Municipal Da Cameia" },
  { name: "Centro De Saúde De Chivinda", province: "Moxico Leste", municipio: "Administração Municipal Da Cameia" },
  { name: "Centro De Saúde De Sacuaha", province: "Moxico Leste", municipio: "Administração Municipal Da Cameia" },
  { name: "Centro De Saúde Eduardo Gomes", province: "Namibe", municipio: "Administração Municipal Da Bibala" },
  { name: "Centro De Saúde Gabriel Tchipanguela Kapangombe", province: "Namibe", municipio: "Administração Municipal Da Bibala" },
  { name: "Centro De Saúde José Tchombe", province: "Namibe", municipio: "Administração Municipal Da Bibala" },
  { name: "Centro De Saúde 5 De Abril I", province: "Namibe", municipio: "Administração Municipal Do Moçâmedes" },
  { name: "Centro De Saúde 5 De Abril Ii", province: "Namibe", municipio: "Administração Municipal Do Moçâmedes" },
  { name: "Centro De Saúde Aristides Sombreiro", province: "Namibe", municipio: "Administração Municipal Do Moçâmedes" },
  { name: "Centro De Saúde Do Forte Santa Rita", province: "Namibe", municipio: "Administração Municipal Do Moçâmedes" },
  { name: "Centro De Saúde Do Valódia I", province: "Namibe", municipio: "Administração Municipal Do Moçâmedes" },
  { name: "Centro De Saúde Do Valódia Ii", province: "Namibe", municipio: "Administração Municipal Do Moçâmedes" },
  { name: "Centro De Saúde Eucaliptos", province: "Namibe", municipio: "Administração Municipal Do Moçâmedes" },
  { name: "Centro De Saúde Praia Amélia", province: "Namibe", municipio: "Administração Municipal Do Moçâmedes" },
  { name: "Centro De Saúde Da Zona Sul", province: "Namibe", municipio: "Administração Municipal Do Tômbwa" },
  { name: "Centro De Saúde De Referência Felisberto João Agostinho", province: "Namibe", municipio: "Administração Municipal Do Tômbwa" },
  { name: "Centro De Saúde Do Coroca", province: "Namibe", municipio: "Administração Municipal Do Tômbwa" },
  { name: "Centro De Saúde De Referência Inácio Paquete - Cainde", province: "Namibe", municipio: "Administração Municipal Do Virei" },
  { name: "Centro De Saúde De Referência De Lucunga", province: "Uíge", municipio: "Administração Municipal Do Lucunga" },
  { name: "Centro De Saúde Do Bamba Matamba", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Cabala", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Cangundo", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Cawa-Feira", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Dimuca", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Longe Zeca", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Mbanza Negage", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Pumba", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Quindinga", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Quisseque", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde Do Quituia", province: "Uíge", municipio: "Administração Municipal Do Negage" },
  { name: "Centro De Saúde De Referência Da Centralidade Do Quilumosso", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Calumbo", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Candombe Novo", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Casseche", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Catula", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Culo", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Kamacoco", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Kilala", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Paco Benz", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Quiongua", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Tange", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde Do Bairro Pedreira", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde Do Quica", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde Madalena José Mário Cano", province: "Uíge", municipio: "Administração Municipal Do Uíge" },
  { name: "Centro De Saúde De Referência Do Kaluka", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
  { name: "Centro De Saúde De Referência Do Madimba", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
  { name: "Centro De Saúde De Referência Do Nkalambata", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
  { name: "Centro De Saúde De Referência Do Nkiende", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
  { name: "Centro De Saúde Integrado", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
  { name: "Centro De Saúde Kianganga", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
  { name: "Centro De Saúde Mbanza Mbamba", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
  { name: "Centro De Saúde Mbumbuzi", province: "Zaire", municipio: "Administração Municipal De Mbanza Kongo" },
];

const MUNICIPIOS_BY_PROVINCE = {
  "Bengo": ["Ambriz", "Bula Atumba", "Dande", "Dembos", "Muxaluando", "Nambuangongo", "Pango Aluquém", "Quibaxe"],
  "Benguela": ["Balombo", "Baía Farta", "Benguela", "Bocoio", "Caimbambo", "Catumbela", "Chongorói", "Cubal", "Dombe Grande", "Ganda", "Lobito"],
  "Bié": ["Andulo", "Camacupa", "Catabola", "Chicala", "Chinguar", "Chitembo", "Cuemba", "Cuito", "Cunhinga", "Cuíto", "Mumbué", "Nharea", "Nharêa"],
  "Cabinda": ["Belize", "Buco Zau", "Buco-Zau", "Cabinda", "Cacongo", "Liambo", "Massabi"],
  "Cuando": ["Cuito Cuanavale", "Dirico", "Mavinga", "Rivungo"],
  "Cuando Cubango": ["Calai", "Cuangar", "Cuchi", "Cuito Cuanavale", "Menongue", "Nancova"],
  "Cuanza Norte": ["Ambaca", "Banga", "Bolongongo", "Cambambe", "Cazengo", "Golungo Alto", "Gonguembo", "Lucala", "Ngonguembo", "Quiculungo", "Samba Caju", "Samba Cajú"],
  "Cuanza Sul": ["Amboim", "Boa Entrada", "Calulo", "Cassongue", "Cela", "Conda", "Ebo", "Gabela", "Libolo", "Mussende", "Porto Amboim", "Quibala", "Quilenda", "Seles", "Sumbe", "Waku Kungo"],
  "Cunene": ["Cafima", "Cahama", "Chissuata", "Chitado", "Cuanhama", "Curoca", "Cuvelai", "Humbe", "Mupa", "Namacunde", "Naulila", "Nehone", "Ombadja"],
  "Huambo": ["Alto Hama", "Bailundo", "Cachiungo", "Caála", "Chicala Choloanga", "Chicala-Choloanga", "Chinjenje", "Ecunha", "Huambo", "Londuimbali", "Longonjo", "Mungo", "Ucuma"],
  "Huíla": ["Caconda", "Cacula", "Caluquembe", "Capelongo", "Capunda Cavilongo", "Chiange", "Chibia", "Chicomba", "Chipindo", "Chituto", "Cuvango", "Gambos", "Hoque", "Humpata", "Jamba", "Jamba Mineira", "Lubango", "Matala", "Palanca", "Quilengues", "Quipungo", "Viti Vivali"],
  "Icolo e Bengo": ["Bom Jesus", "Cabiri", "Cabo Ledo", "Calumbo", "Catete", "Quiçama", "Sequele"],
  "Luanda": ["Belas", "Cacuaco", "Camama", "Cazenga", "Hoji-ya-Henda", "Ingombota", "Kilamba", "Kilamba Kiaxi", "Maianga", "Mulenvos", "Mussulo", "Rangel", "Samba", "Sambizanga", "Talatona", "Viana"],
  "Lunda Norte": ["Cambulo", "Capenda-Camulemba", "Caungula", "Chitato", "Cuango", "Cuílo", "Dundo", "Lubalo", "Lucapa", "Lóvua", "Xá Muteba", "Xá-Muteba"],
  "Lunda Sul": ["Cacolo", "Cassengo", "Dala", "Muconda", "Saurimo"],
  "Malanje": ["Caculama", "Cacuso", "Cahombo", "Calandula", "Cambundi Catembo", "Cambundi-Catembo", "Cangandala", "Caombo", "Cuaba Nzoji", "Cunda-Dia-Baze", "Kiwaba Nzoji", "Kunda Dya Baze", "Luquembo", "Malanje", "Marimba", "Massango", "Mucari", "Quela", "Quirima", "Quêssua"],
  "Moxico": ["Alto Cuito", "Camanongue", "Cangamba", "Luena", "Lumbala Nguimbo", "Lutembo", "Léua"],
  "Moxico Leste": ["Cameia", "Cazombo", "Luacano", "Luau"],
  "Namibe": ["Bibala", "Camucuio", "Moçâmedes", "Sacomar", "Tômbua", "Tômbwa", "Virei"],
  "Uíge": ["Alto Cauale", "Ambuíla", "Bembe", "Buengas", "Bungo", "Damba", "Lucunga", "Maquela Do Zombo", "Milunga", "Mucaba", "Negage", "Nova Esperança", "Puri", "Quimbele", "Quitexe", "Sanza Pombo", "Songo", "Uíge", "Zombo"],
  "Zaire": ["Cuimba", "Mabanza Congo", "Mbanza Kongo", "Nezeto", "Nzeto", "Nóqui", "Soio", "Soyo", "Tomboco"],
};

function AngolaMap({ selected, onSelect, donors, requests = [] }) {
  const mapEl = useRef(null);
  const mapObj = useRef(null);
  const markers = useRef([]);
  const hospitalLayer = useRef(null);
  const firstFly = useRef(true);
  const ANGOLA_BOUNDS = [[-18.2, 11.4], [-4.2, 24.2]];

  useEffect(() => {
    if (mapObj.current || !mapEl.current) return;
    const map = L.map(mapEl.current, { zoomControl: false, minZoom: 4, maxZoom: 16, attributionControl: true });
    mapObj.current = map;
    map.fitBounds(ANGOLA_BOUNDS, { padding: [10, 10] });
    L.control.zoom({ position: "bottomright" }).addTo(map);
    // OpenStreetMap não precisa de chave. O tom escuro vem do CSS (classe mainga-tiles).
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 18,
      className: "mainga-tiles",
    }).addTo(map);
    setTimeout(() => map.invalidateSize(), 200);
    return () => { map.remove(); mapObj.current = null; };
  }, []);

  // províncias: círculo com o número de doadores disponíveis
  useEffect(() => {
    const map = mapObj.current;
    if (!map) return;
    markers.current.forEach((m) => m.remove());
    markers.current = [];
    Object.entries(PROVINCE_COORDS).forEach(([prov, coords]) => {
      const count = donors.filter((d) => d.province === prov && d.available).length;
      const isSelected = selected === prov;
      const openHere = requests.filter((r) => r.province === prov && r.status === "aberto" && r.approved);
      const alert = openHere.length > 0;
      const size = count > 0 || isSelected || alert ? 30 : 12;
      const icon = L.divIcon({
        className: "pm-wrap",
        html: `<div class="pm ${count > 0 ? "pm-on" : "pm-off"} ${isSelected ? "pm-sel" : ""} ${alert ? "pm-alert" : ""}">${count > 0 ? (count > 99 ? "99+" : count) : alert ? "!" : ""}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      const marker = L.marker(coords, { icon, zIndexOffset: isSelected ? 1000 : count > 0 ? 100 : 0, keyboard: false }).addTo(map);
      marker.bindTooltip(
        `<strong>${prov}</strong><br/>${count > 0 ? `${count} doador${count > 1 ? "es" : ""} disponíve${count > 1 ? "is" : "l"}` : "Ainda sem doadores"}${alert ? `<br/><span style="color:${C.garnet}">🚨 ${openHere.length} pedido${openHere.length > 1 ? "s" : ""} em aberto</span>` : ""}`,
        { direction: "top", offset: [0, -size / 2], opacity: 1, className: "mainga-tip" }
      );
      marker.on("click", () => onSelect(isSelected ? "Todas" : prov));
      markers.current.push(marker);
    });
  }, [selected, donors, requests]);

  // aproxima da província escolhida, ou volta a mostrar Angola inteira
  useEffect(() => {
    const map = mapObj.current;
    if (!map) return;
    if (firstFly.current) { firstFly.current = false; return; }
    if (selected !== "Todas" && PROVINCE_COORDS[selected]) {
      map.flyTo(PROVINCE_COORDS[selected], 8, { duration: 0.9 });
    } else {
      map.flyToBounds(ANGOLA_BOUNDS, { padding: [10, 10], duration: 0.9 });
    }
  }, [selected]);

  // hospitais de referência: só aparecem ao aproximar (zoom 8 ou mais), em espiral à volta de cada província
  useEffect(() => {
    const map = mapObj.current;
    if (!map) return;
    hospitalLayer.current?.remove();
    const group = L.layerGroup();
    hospitalLayer.current = group;
    const syncHospitals = () => {
      if (!mapObj.current) return;
      if (map.getZoom() >= 8) { if (!map.hasLayer(group)) group.addTo(map); }
      else if (map.hasLayer(group)) group.remove();
    };
    map.on("zoomend", syncHospitals);
    const hospitalIcon = L.divIcon({
      className: "pm-wrap",
      html: `<div class="hm"><svg width="10" height="10" viewBox="0 0 10 10"><path d="M4 1h2v3h3v2H6v3H4V6H1V4h3z" fill="#fff"/></svg></div>`,
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    });
    const GOLDEN_ANGLE = 2.399963229728653;
    const seenPerProvince = {};
    HOSPITALS.forEach((h) => {
      const base = PROVINCE_COORDS[h.province];
      if (!base) return;
      const n = seenPerProvince[h.province] || 0;
      seenPerProvince[h.province] = n + 1;
      const angle = n * GOLDEN_ANGLE;
      const radius = 0.02 * Math.sqrt(n);
      const offset = [base[0] + Math.cos(angle) * radius, base[1] + Math.sin(angle) * radius];
      L.marker(offset, { icon: hospitalIcon, keyboard: false })
        .addTo(group)
        .bindTooltip(`<strong>${h.name}</strong><br/>Hospital de referência`, { direction: "top", offset: [0, -10], opacity: 1, className: "mainga-tip" });
    });
    syncHospitals();
    return () => { map.off("zoomend", syncHospitals); };
  }, []);

  const locateMe = () => {
    if (!navigator.geolocation || !mapObj.current) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => mapObj.current.flyTo([pos.coords.latitude, pos.coords.longitude], 9, { duration: 0.9 }),
      () => {}
    );
  };

  const glass = { background: "rgba(20,16,13,0.82)", border: `1px solid ${C.line}`, backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)" };

  return (
    <div className="rounded-2xl overflow-hidden mb-5 relative" style={{ border: `1px solid ${C.line}`, boxShadow: "0 8px 30px rgba(0,0,0,0.45)" }}>
      <div ref={mapEl} style={{ height: 400, width: "100%", background: "#1a1a1a" }} />

      {/* topo esquerdo: o que está seleccionado */}
      <div className="absolute top-3 left-3 right-28 flex items-center gap-2 pointer-events-none" style={{ zIndex: 1000 }}>
        <div className="px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-2 pointer-events-auto max-w-full" style={{ ...glass, color: C.paper }}>
          {selected === "Todas" ? (
            <><MapPin size={12} color={C.gold} /> <span className="truncate">Toque numa província</span></>
          ) : (
            <>
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: C.garnet }} />
              <span className="truncate">{selected}</span>
              <button onClick={() => onSelect("Todas")} aria-label="Limpar província" style={{ color: C.muted }}><X size={13} /></button>
            </>
          )}
        </div>
      </div>

      <button
        onClick={locateMe}
        className="absolute top-3 right-3 px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-transform active:scale-95"
        style={{ ...glass, color: C.paper, zIndex: 1000 }}
      >
        <MapPin size={12} color={C.gold} /> Perto de mim
      </button>

      {/* legenda sobre o mapa */}
      <div className="absolute bottom-3 left-3 px-3 py-2 rounded-xl text-[11px] flex flex-col gap-1.5" style={{ ...glass, color: C.muted, zIndex: 1000 }}>
        <span className="flex items-center gap-2">
          <span className="inline-flex items-center justify-center rounded-full font-bold" style={{ width: 16, height: 16, background: C.gold, color: "#231506", fontSize: 9, fontFamily: "'JetBrains Mono', monospace" }}>3</span>
          Doadores disponíveis
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-block rounded-full" style={{ width: 16, height: 16, border: `2px solid ${C.garnet}` }} />
          Pedido em aberto
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-block rounded-full" style={{ width: 9, height: 9, background: "#6b6b6b", marginLeft: 3, marginRight: 1 }} />
          Sem doadores ainda
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-block rounded-full" style={{ width: 16, height: 16, background: "#3B82C4", border: "1.5px solid #fff" }} />
          Hospitais (aproxime)
        </span>
      </div>
    </div>
  );
}

function Procurar({ donors, requests = [], onReveal, loggedIn, lang }) {
  const [type, setType] = useState("Todos");
  const [province, setProvince] = useState("Todas");
  const [revealed, setRevealed] = useState({});
  const [revealing, setRevealing] = useState(null);
  const [copied, setCopied] = useState(null);

  const results = donors.filter(
    (d) =>
      (type === "Todos" || d.bloodType === type) &&
      (province === "Todas" || d.province === province) &&
      d.available &&
      donorIsEligible(d)
  );

  const reveal = async (donorId) => {
    setRevealing(donorId);
    try {
      const contact = await onReveal(donorId);
      if (contact) setRevealed((r) => ({ ...r, [donorId]: contact }));
    } catch (err) {
      console.error("reveal error:", err);
    } finally {
      setRevealing(null);
    }
  };

  const copyPhone = async (donorId, phone) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopied(donorId);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* clipboard indisponível, sem problema, o número já está visível */
    }
  };

  return (
    <div className="fadeUp">
      <div className="relative rounded-2xl overflow-hidden mb-5" style={{ height: 130, border: `1px solid ${C.line}` }}>
        <Photo src={HERO_PHOTOS[7].url} className="absolute inset-0 w-full h-full object-cover" style={{ filter: "brightness(0.5)" }} />
        <div className="absolute inset-0" style={{ background: "linear-gradient(to top, rgba(20,16,13,0.95), rgba(20,16,13,0.2))" }} />
        <div className="absolute inset-0 flex flex-col justify-end p-5">
          <h2 className="text-2xl sm:text-3xl font-extrabold" style={{ fontFamily: "'Bricolage Grotesque', sans-serif", color: C.paper }}>
            {t(lang, "procurar_title")}
          </h2>
          <p className="text-xs sm:text-sm mt-1" style={{ color: "rgba(245,237,228,0.8)" }}>{t(lang, "procurar_subtitle")}</p>
        </div>
      </div>

      <AngolaMap selected={province} onSelect={setProvince} donors={donors} requests={requests} />

      {/* grupo sanguíneo: botões em vez de lista, mais rápido de tocar */}
      <div className="mb-3">
        <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>Grupo sanguíneo</div>
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
          {["Todos", ...BLOOD_TYPES].map((bt) => {
            const on = type === bt;
            return (
              <button
                key={bt}
                onClick={() => setType(bt)}
                aria-pressed={on}
                className="shrink-0 px-4 h-10 rounded-full text-sm font-bold transition-colors"
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  background: on ? C.garnet : C.surfaceRaised,
                  color: on ? "#fff" : C.muted,
                  border: `1.5px solid ${on ? C.garnet : C.line}`,
                  boxShadow: on ? `0 0 0 3px ${C.garnetSoft}` : "none",
                }}
              >
                {bt}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap mb-5">
        <select value={province} onChange={(e) => setProvince(e.target.value)} className={inputClass} style={{ ...inputStyle, width: "auto" }} aria-label="Província">
          <option value="Todas">Todas as províncias</option>
          {PROVINCES.map((p) => <option key={p}>{p}</option>)}
        </select>
        <div className="text-sm" style={{ color: C.muted }}>
          <strong style={{ color: results.length > 0 ? C.green : C.paper, fontFamily: "'JetBrains Mono', monospace", fontSize: "1.1rem" }}>{results.length}</strong>{" "}
          doador{results.length !== 1 ? "es" : ""} disponíve{results.length !== 1 ? "is" : "l"}
          {type !== "Todos" ? ` · ${type}` : ""}{province !== "Todas" ? ` · ${province}` : ""}
        </div>
      </div>

      {!loggedIn && results.length > 0 && (
        <div className="mb-4 rounded-xl px-4 py-3 text-xs flex items-center gap-2.5" style={{ background: C.goldSoft, color: C.gold }}>
          <Lock size={14} className="shrink-0" />
          Para proteger os doadores, o contacto só aparece a quem tem conta. É grátis e leva um minuto.
        </div>
      )}

      {results.length === 0 ? (
        <div className="text-center py-14 px-5 rounded-2xl" style={{ background: C.surface, border: `1px dashed ${C.line}`, color: C.muted }}>
          <Search size={26} color={C.faint} className="mx-auto mb-3" />
          <p className="font-semibold mb-1" style={{ color: C.paper }}>Ninguém encontrado com estes filtros.</p>
          <p className="text-sm mb-4">Tente outro grupo sanguíneo ou outra província. Um doador O- serve para qualquer grupo.</p>
          {(type !== "Todos" || province !== "Todas") && (
            <Btn variant="ghost" onClick={() => { setType("Todos"); setProvince("Todas"); }}>Limpar filtros</Btn>
          )}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {results.map((d) => {
            const contact = revealed[d.id];
            return (
              <div key={d.id} className="rounded-2xl p-4 flex items-center gap-3.5" style={{ background: C.surface, boxShadow: "0 2px 10px rgba(0,0,0,0.35)", border: `1px solid ${C.line}` }}>
                <div
                  className="w-14 h-14 rounded-full flex items-center justify-center font-bold shrink-0"
                  style={{ background: `linear-gradient(135deg, ${C.garnet}, ${C.garnetDeep})`, color: "#fff", fontFamily: "'JetBrains Mono', monospace", fontSize: "1.05rem", boxShadow: `0 0 0 4px ${C.garnetSoft}` }}
                >
                  {d.bloodType}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold truncate" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{d.name}</div>
                  <div className="text-xs flex items-center gap-1 mb-1.5" style={{ color: C.muted }}>
                    <MapPin size={11} /> {d.city ? `${d.city}, ` : ""}{d.province}
                  </div>
                  {contact ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold" style={{ color: C.paper, fontFamily: "'JetBrains Mono', monospace" }}>
                        {contact.phone}
                      </span>
                      <button
                        onClick={() => copyPhone(d.id, contact.phone)}
                        className="text-xs font-semibold"
                        style={{ color: copied === d.id ? C.green : C.faint }}
                      >
                        {copied === d.id ? "Copiado ✓" : "Copiar"}
                      </button>
                      <a href={`tel:${contact.phone}`} className="text-xs flex items-center gap-1 font-semibold" style={{ color: C.green }}>
                        <Phone size={11} /> Ligar
                      </a>
                      {contact.whatsapp && (
                        <a href={whatsappLink(contact.phone, "Olá! Encontrei o seu contacto no Mainga. Precisamos de um doador de sangue.")} target="_blank" rel="noopener noreferrer" className="text-xs flex items-center gap-1 font-semibold" style={{ color: C.gold }}>
                          <MessageCircle size={11} /> WhatsApp
                        </a>
                      )}
                    </div>
                  ) : (
                    <button
                      onClick={() => reveal(d.id)}
                      disabled={revealing === d.id}
                      className="text-xs font-semibold inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full"
                      style={{ color: C.garnet, background: C.garnetSoft }}
                    >
                      <Lock size={11} /> {revealing === d.id ? "A revelar…" : "Revelar contacto"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------- REGISTAR ---------- */
function Registar({ onSubmit, existing, onDelete, onEnablePush, onGoFeed, onGoCard, showToast, institutions }) {
  const [justRegistered, setJustRegistered] = useState(false);
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState(null);
  const [partnerInstitution, setPartnerInstitution] = useState("");
  const [institutionId, setInstitutionId] = useState("");
  const [bloodType, setBloodType] = useState(null);
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState(true);
  const [inAngola, setInAngola] = useState(true);
  const [province, setProvince] = useState("Luanda");
  const [city, setCity] = useState("");
  const [cityMode, setCityMode] = useState("lista"); // "lista" | "outro"
  const [available, setAvailable] = useState(true);
  const [lastDonationDate, setLastDonationDate] = useState("");

  const ageNum = Number(age);
  const ageValid = age !== "" && ageNum >= 18 && ageNum <= 69;
  const canSubmit = name && bloodType && phone && ageValid && (!inAngola || city);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [eligibilityModal, setEligibilityModal] = useState(null); // { eligibleDate, months } | null

  const [step, setStep] = useState(0);
  const totalSteps = inAngola ? 3 : 2;
  const phoneNormalized = toInternationalPhone(phone);
  const STEP_TITLES = ["Sobre si", "Sangue e contacto", "Onde e quando"];

  const validateStep = (n) => {
    if (n === 0) {
      if (!name.trim()) return "Diga-nos o seu nome.";
      if (!ageValid) return age === "" ? "Indique a sua idade." : "É preciso ter entre 18 e 69 anos para doar sangue em Angola.";
    }
    if (n === 1) {
      if (!bloodType) return "Escolha o seu grupo sanguíneo. Se não sabe, pode perguntar num hospital ou verificar o cartão de doador.";
      if (!phoneNormalized) return "Número inválido. Escreva-o com o indicativo, por exemplo +244 923 456 789.";
    }
    if (n === 2 && inAngola && !city) return "Escolha o seu município ou cidade.";
    return "";
  };
  const goNext = () => {
    const e = validateStep(step);
    if (e) { setError(e); return; }
    setError("");
    setStep((n) => n + 1);
    try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { /* sem problema */ }
  };
  const goBack = () => { setError(""); setStep((n) => Math.max(0, n - 1)); };

  const submit = (e) => {
    e?.preventDefault?.();
    if (!canSubmit || !phoneNormalized) {
      if (!phoneNormalized && phone) { setError("Número inválido. Escreva-o com o indicativo, por exemplo +244 923 456 789."); return; }
      const missing = [];
      if (!name) missing.push("nome");
      if (!ageValid) missing.push(age === "" ? "idade" : "idade entre 18 e 69 anos (exigência legal para doar sangue em Angola)");
      if (!bloodType) missing.push("grupo sanguíneo");
      if (!phone) missing.push("telefone");
      if (inAngola && !city) missing.push("cidade");
      setError(`Falta preencher: ${missing.join(", ")}.`);
      return;
    }
    setError("");
    setJustRegistered(true);
    onSubmit({
      name,
      age: ageNum,
      sex,
      bloodType,
      phone: phoneNormalized,
      whatsapp,
      diaspora: !inAngola,
      province: inAngola ? province : null,
      city: inAngola ? city : null,
      available: inAngola ? available : false,
      lastDonationDate: lastDonationDate || null,
      institutionId: institutionId && institutionId !== "__outra__" ? institutionId : null,
      partnerInstitution: institutionId === "__outra__" ? partnerInstitution || null : null,
    });

    // avisa já, na hora, se a pessoa ainda não pode doar (com base no sexo e na última doação)
    if (lastDonationDate) {
      const elig = donorEligibleDate(lastDonationDate, sex);
      if (elig && elig.getTime() > Date.now()) {
        const months = sex === "feminino" ? "4 meses" : "3 meses";
        setEligibilityModal({ eligibleDate: elig, months });
      } else {
        showToast?.("Registo feito! Já está elegível para doar e pode ser contactado.");
      }
    } else {
      showToast?.("Registo feito! Obrigado por se juntar à Mainga.");
    }

    setStep(0); setName(""); setAge(""); setSex(null); setBloodType(null); setPhone(""); setCity(""); setLastDonationDate(""); setPartnerInstitution(""); setInstitutionId("");
  };

  if (existing && justRegistered) {
    const inviteText = `🩸 Acabei de me registar como doador de sangue na Mainga. É gratuito e demora 2 minutos. Se formos muitos, ninguém fica à espera de sangue. Registe-se também: ${SITE_URL}`;
    const eligibleDate = donorEligibleDate(existing.lastDonationDate, existing.sex);
    const eligible = donorIsEligible(existing);
    return (
      <>
        {eligibilityModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: "rgba(0,0,0,0.8)" }}>
            <div className="max-w-sm w-full rounded-2xl p-6 text-center" style={{ background: C.surface, border: `2px solid ${C.gold}` }}>
              <ShieldAlert size={36} color={C.gold} className="mx-auto mb-4" />
              <h2 className="text-lg font-extrabold mb-3 uppercase tracking-wide" style={{ color: C.gold }}>Ainda não pode doar</h2>
              <p className="text-sm mb-2" style={{ color: C.paper }}>Por regra obrigatória de segurança, é preciso esperar:</p>
              <p className="text-3xl font-extrabold mb-3" style={{ color: C.paper, fontFamily: "'Bricolage Grotesque', sans-serif" }}>{eligibilityModal.months}</p>
              <p className="text-sm mb-1" style={{ color: C.muted }}>entre doações. Só volta a ficar disponível a partir de:</p>
              <p className="text-lg font-extrabold mb-6" style={{ color: C.paper }}>{eligibilityModal.eligibleDate.toLocaleDateString("pt-PT")}</p>
              <Btn full onClick={() => setEligibilityModal(null)}>Entendi</Btn>
            </div>
          </div>
        )}
        <DropBurst />
        <div className="fadeUp max-w-md mx-auto py-8">
          <div className="text-center mb-7">
            <div className="w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-4" style={{ background: C.garnetSoft, boxShadow: `0 0 0 8px ${C.garnetSoft}` }}>
              <Heart size={34} color={C.garnet} fill={C.garnet} />
            </div>
            <h2 className="text-2xl font-extrabold mb-2" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
              Obrigado, {existing.name.split(" ")[0]}.
            </h2>
            <p className="text-sm" style={{ color: C.muted }}>
              Já faz parte da Mainga. Alguém, algures, pode vir a agradecer-lhe por este passo.
            </p>
            {!existing.diaspora && (
              <div className="mt-4 inline-block rounded-full px-4 py-1.5 text-xs font-semibold" style={{ background: eligible ? C.greenSoft : C.goldSoft, color: eligible ? C.green : C.gold }}>
                {eligible ? "Já pode doar sangue neste momento" : `Pode doar de novo a partir de ${eligibleDate.toLocaleDateString("pt-PT")}`}
              </div>
            )}
          </div>

          <div className="rounded-2xl p-5 mb-4" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
            <div className="text-xs font-bold uppercase tracking-wide mb-3" style={{ color: C.gold, fontFamily: "'JetBrains Mono', monospace" }}>O que acontece agora</div>
            <ol className="space-y-3 text-sm" style={{ color: C.muted }}>
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0" style={{ background: C.garnet, color: "#fff" }}>1</span>
                <span>{existing.diaspora
                  ? "Pode partilhar pedidos e espalhar a Mainga. Não aparece nas correspondências, porque doar exige estar em Angola."
                  : <>Quando alguém precisar de sangue compatível com o seu grupo (<strong style={{ color: C.paper }}>{existing.bloodType}</strong>) perto de si, o pedido aparece-lhe aqui.</>}</span>
              </li>
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0" style={{ background: C.garnet, color: "#fff" }}>2</span>
                <span>O seu telefone fica protegido. Só quem tem conta e pede para revelar o contacto o vê.</span>
              </li>
              <li className="flex gap-3">
                <span className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0" style={{ background: C.garnet, color: "#fff" }}>3</span>
                <span>Antes de cada doação, a equipa de saúde faz uma triagem rápida. É ela que decide se pode doar nesse dia.</span>
              </li>
            </ol>
          </div>

          <div className="space-y-2.5">
            {!existing.diaspora && (
              <Btn full variant="gold" icon={Bell} onClick={onEnablePush}>Avisar-me no telemóvel quando houver um pedido</Btn>
            )}
            <Btn full icon={Send} onClick={() => shareRequest(inviteText)}>Convidar amigos pelo WhatsApp</Btn>
            <Btn full variant="subtle" icon={Heart} onClick={() => { setJustRegistered(false); onGoCard?.(); }}>Criar o meu cartão de doador</Btn>
            <p className="text-xs text-center" style={{ color: C.faint }}>Quanto mais pessoas registadas, mais depressa um pedido encontra um doador.</p>
            <Btn full variant="ghost" icon={ArrowRight} onClick={() => { setJustRegistered(false); onGoFeed?.(); }}>Ver pedidos urgentes</Btn>
          </div>
        </div>
      </>
    );
  }

  if (existing) {
    const eligibleDate = donorEligibleDate(existing.lastDonationDate, existing.sex);
    const eligible = donorIsEligible(existing);
    return (
      <>
        {eligibilityModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: "rgba(0,0,0,0.8)" }}>
            <div className="max-w-sm w-full rounded-2xl p-6 text-center" style={{ background: C.surface, border: `2px solid ${C.gold}` }}>
              <ShieldAlert size={36} color={C.gold} className="mx-auto mb-4" />
              <h2 className="text-lg font-extrabold mb-3 uppercase tracking-wide" style={{ color: C.gold }}>
                Ainda não pode doar
              </h2>
              <p className="text-sm mb-2" style={{ color: C.paper }}>
                Por regra obrigatória de segurança, é preciso esperar:
              </p>
              <p className="text-3xl font-extrabold mb-3" style={{ color: C.paper, fontFamily: "'Bricolage Grotesque', sans-serif" }}>
                {eligibilityModal.months}
              </p>
              <p className="text-sm mb-1" style={{ color: C.muted }}>entre doações. Só volta a ficar disponível a partir de:</p>
              <p className="text-lg font-extrabold mb-6" style={{ color: C.paper }}>
                {eligibilityModal.eligibleDate.toLocaleDateString("pt-PT")}
              </p>
              <Btn full onClick={() => setEligibilityModal(null)}>Entendi</Btn>
            </div>
          </div>
        )}
      <div className="fadeUp max-w-md mx-auto text-center py-16">
        <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4" style={{ background: C.greenSoft }}>
          <Check size={26} color={C.green} />
        </div>
        <h2 className="text-xl font-extrabold mb-2" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
          Já estás registado, {existing.name.split(" ")[0]}
        </h2>
        {existing.diaspora ? (
          <p className="text-sm" style={{ color: C.muted }}>
            Grupo {existing.bloodType} · registado como apoiante na diáspora. Não apareces nas
            correspondências automáticas. Mas podes continuar a partilhar pedidos e a espalhar a Mainga.
          </p>
        ) : (
          <p className="text-sm" style={{ color: C.muted }}>
            Grupo {existing.bloodType} · {existing.city}, {existing.province}. Quando alguém publicar um
            pedido compatível na tua zona, vai aparecer no feed.
          </p>
        )}

        {!existing.diaspora && (
          <div
            className="mt-4 rounded-lg p-3 text-sm"
            style={{ background: eligible ? C.greenSoft : C.goldSoft, color: eligible ? C.green : C.gold }}
          >
            {eligible
              ? "Já podes doar sangue neste momento."
              : `Podes doar de novo a partir de ${eligibleDate.toLocaleDateString("pt-PT")}.`}
          </div>
        )}

        {!existing.diaspora && (
          <div className="mt-4">
            <Btn full variant="gold" icon={Bell} onClick={onEnablePush}>
              Avisar-me quando houver um pedido compatível
            </Btn>
            <p className="text-xs mt-2" style={{ color: C.faint }}>
              Recebe um aviso no telemóvel mesmo com a app fechada, quando alguém precisar do seu tipo sanguíneo perto de si.
            </p>
          </div>
        )}

        <div className="mt-6">
          {confirmDelete ? (
            <div className="flex items-center justify-center gap-2">
              <span className="text-xs" style={{ color: C.muted }}>Apagar mesmo este registo?</span>
              <Btn variant="primary" onClick={() => onDelete(existing.id)}>Sim, apagar</Btn>
              <Btn variant="ghost" onClick={() => setConfirmDelete(false)}>Cancelar</Btn>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDelete(true)}
              className="text-xs font-semibold"
              style={{ color: C.faint }}
            >
              Apagar este registo
            </button>
          )}
        </div>
      </div>
      </>
    );
  }

  return (
    <>
      {eligibilityModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" style={{ background: "rgba(0,0,0,0.8)" }}>
          <div className="max-w-sm w-full rounded-2xl p-6 text-center" style={{ background: C.surface, border: `2px solid ${C.gold}` }}>
            <ShieldAlert size={36} color={C.gold} className="mx-auto mb-4" />
            <h2 className="text-lg font-extrabold mb-3 uppercase tracking-wide" style={{ color: C.gold }}>
              Ainda não pode doar
            </h2>
            <p className="text-sm mb-2" style={{ color: C.paper }}>
              Por regra obrigatória de segurança, é preciso esperar:
            </p>
            <p className="text-3xl font-extrabold mb-3" style={{ color: C.paper, fontFamily: "'Bricolage Grotesque', sans-serif" }}>
              {eligibilityModal.months}
            </p>
            <p className="text-sm mb-1" style={{ color: C.muted }}>entre doações. Só volta a ficar disponível a partir de:</p>
            <p className="text-lg font-extrabold mb-6" style={{ color: C.paper }}>
              {eligibilityModal.eligibleDate.toLocaleDateString("pt-PT")}
            </p>
            <Btn full onClick={() => setEligibilityModal(null)}>Entendi</Btn>
          </div>
        </div>
      )}
    <div className="fadeUp max-w-lg mx-auto">
      <h2 className="text-2xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
        Ser doador
      </h2>
      <p className="text-sm mb-6" style={{ color: C.muted }}>
        Dois minutos agora podem ser o tempo de vida de alguém depois.
      </p>

      <div className="mb-7">
        <div className="flex items-center justify-between text-xs mb-2" style={{ color: C.muted }}>
          <span className="font-semibold" style={{ color: C.paper }}>Passo {step + 1} de {totalSteps}: {STEP_TITLES[step]}</span>
          <span>{step + 1 < totalSteps ? "Quase lá" : "Último passo"}</span>
        </div>
        <div className="flex gap-1.5">
          {Array.from({ length: totalSteps }).map((_, i) => (
            <div key={i} className="h-1.5 flex-1 rounded-full" style={{ background: i <= step ? C.garnet : C.line, transition: "background .3s" }} />
          ))}
        </div>
      </div>

      <div>
        {step === 0 && (<>
        <Field label="Onde estás neste momento?">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setInAngola(true)}
              className="px-3 py-2.5 rounded-lg text-sm font-semibold text-left"
              style={{
                background: inAngola ? C.garnetSoft : C.surfaceRaised,
                color: inAngola ? C.garnet : C.muted,
                border: `1.5px solid ${inAngola ? C.garnet : C.line}`,
              }}
            >
              Em Angola
            </button>
            <button
              type="button"
              onClick={() => setInAngola(false)}
              className="px-3 py-2.5 rounded-lg text-sm font-semibold text-left"
              style={{
                background: !inAngola ? C.goldSoft : C.surfaceRaised,
                color: !inAngola ? C.gold : C.muted,
                border: `1.5px solid ${!inAngola ? C.gold : C.line}`,
              }}
            >
              Na diáspora
            </button>
          </div>
          {!inAngola && (
            <p className="text-xs mt-2" style={{ color: C.faint }}>
              A doação exige presença física, por isso não entras nas correspondências automáticas.
              Mesmo assim, o teu registo ajuda a mostrar o alcance da comunidade e podes partilhar pedidos.
            </p>
          )}
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Nome completo">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} style={inputStyle} placeholder="O teu nome" />
          </Field>
          <Field label="Idade">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={120}
              value={age}
              onChange={(e) => setAge(e.target.value)}
              className={inputClass}
              style={inputStyle}
              placeholder="Ex: 25"
            />
          </Field>
        </div>
        <p className="text-xs -mt-3 mb-4" style={{ color: C.faint }}>
          É preciso ter entre 18 e 69 anos para doar sangue em Angola.
        </p>

        <Field label="Sexo (opcional)">
          <div className="grid grid-cols-2 gap-2">
            {[["feminino", "Feminino"], ["masculino", "Masculino"]].map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setSex(sex === val ? null : val)}
                className="py-2.5 rounded-lg text-sm font-semibold transition-colors"
                style={{
                  border: `1px solid ${sex === val ? C.garnet : C.line}`,
                  background: sex === val ? C.garnetSoft : "transparent",
                  color: sex === val ? C.garnet : C.muted,
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>

        </>)}

        {step === 1 && (<>
        <Field label="Grupo sanguíneo">
          <div className="grid grid-cols-4 gap-2">
            {BLOOD_TYPES.map((t) => (
              <BloodBadge key={t} type={t} selected={bloodType === t} onClick={() => setBloodType(t)} />
            ))}
          </div>
        </Field>

        <Field label="Telefone">
          <input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} style={inputStyle} placeholder={inAngola ? "+244 9XX XXX XXX" : "com indicativo do país"} />
        </Field>
        <p className="text-xs -mt-3 mb-2" style={{ color: C.gold }}>
          Número angolano (9XX XXX XXX): acrescentamos o <strong>+244</strong> por si. De outro país, escreva o indicativo (ex: <strong>+351</strong> Portugal).
        </p>
        <p className="text-xs -mt-3 mb-4 flex items-start gap-1.5" style={{ color: C.faint }}>
          <Lock size={13} className="shrink-0 mt-0.5" /> Protegido. Só é mostrado a quem estiver
          autenticado e clicar em "revelar contacto", com limite diário de segurança.
        </p>

        <label className="flex items-center gap-2 mb-4 text-sm cursor-pointer" style={{ color: C.paper }}>
          <input type="checkbox" checked={whatsapp} onChange={(e) => setWhatsapp(e.target.checked)} style={{ accentColor: C.garnet }} />
          Este número tem WhatsApp
        </label>

        </>)}

        {step === 2 && inAngola && (
          <>
            <UseMyLocationButton showToast={showToast} onFound={(prov) => setProvince(prov)} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Província">
                <select
                  value={province}
                  onChange={(e) => { setProvince(e.target.value); setCity(""); setCityMode("lista"); }}
                  className={inputClass}
                  style={inputStyle}
                >
                  {PROVINCES.map((p) => <option key={p}>{p}</option>)}
                </select>
              </Field>
              <Field label="Município / cidade">
                {cityMode === "lista" ? (
                  <select
                    value={city}
                    onChange={(e) => {
                      if (e.target.value === "__outro__") { setCityMode("outro"); setCity(""); }
                      else setCity(e.target.value);
                    }}
                    className={inputClass}
                    style={inputStyle}
                  >
                    <option value="">Escolha…</option>
                    {(MUNICIPIOS_BY_PROVINCE[province] || []).map((m) => <option key={m}>{m}</option>)}
                    <option value="__outro__">Outro</option>
                  </select>
                ) : (
                  <div>
                    <input value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} style={inputStyle} placeholder="Ex: Talatona" />
                    <button type="button" onClick={() => { setCityMode("lista"); setCity(""); }} className="text-xs font-semibold mt-1.5" style={{ color: C.gold }}>
                      ← Escolher da lista
                    </button>
                  </div>
                )}
              </Field>
            </div>

            <Field label="Data da última doação (opcional)">
              <input type="date" value={lastDonationDate} onChange={(e) => setLastDonationDate(e.target.value)} className={inputClass} style={inputStyle} max={new Date().toISOString().slice(0, 10)} />
            </Field>
            <p className="text-xs -mt-3 mb-4" style={{ color: C.faint }}>
              Ajuda a calcular quando podes doar de novo (mínimo de 3 meses para homens, 4 para mulheres). Deixa em branco se nunca doaste ou não te lembras.
            </p>

            <Field label="És doador fiel de alguma instituição ou banco de sangue? (opcional)">
              <select
                value={institutionId}
                onChange={(e) => { setInstitutionId(e.target.value); if (e.target.value !== "__outra__") setPartnerInstitution(""); }}
                className={inputClass}
                style={inputStyle}
              >
                <option value="">Nenhuma / prefiro não indicar</option>
                {(institutions || []).map((i) => (
                  <option key={i.id} value={i.id}>{i.name} ({i.province})</option>
                ))}
                <option value="__outra__">Outra (escrever o nome)</option>
              </select>
            </Field>
            {institutionId === "__outra__" && (
              <div className="-mt-2 mb-4">
                <input
                  value={partnerInstitution}
                  onChange={(e) => setPartnerInstitution(e.target.value)}
                  className={inputClass}
                  style={inputStyle}
                  placeholder="Nome da instituição"
                />
              </div>
            )}
            <p className="text-xs -mt-3 mb-4" style={{ color: C.faint }}>
              A instituição escolhida poderá ver o teu nome, grupo sanguíneo, localização e data da última doação, para acompanhar os seus doadores.
            </p>

            <label className="flex items-center gap-2 mb-6 text-sm cursor-pointer" style={{ color: C.paper }}>
              <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} style={{ accentColor: C.garnet }} />
              Estou disponível para doar neste momento
            </label>
          </>
        )}

        {error && (
          <p className="text-xs mb-3 flex items-center gap-1.5" style={{ color: C.garnet }}>
            <ShieldAlert size={13} /> {error}
          </p>
        )}
        <div className="flex gap-2">
          {step > 0 && <Btn type="button" variant="ghost" onClick={goBack}>Voltar</Btn>}
          {step < totalSteps - 1 ? (
            <div className="flex-1"><Btn type="button" full icon={ArrowRight} onClick={goNext}>Continuar</Btn></div>
          ) : (
            <div className="flex-1">
              <Btn type="button" full icon={UserPlus} onClick={submit}>
                {inAngola ? "Registar como doador" : "Registar como apoiante"}
              </Btn>
            </div>
          )}
        </div>
      </div>
    </div>
    </>
  );
}

/* ---------- PUBLICAR ---------- */
function Publicar({ donors, onSubmit, onDone, showToast, verifiedName, onGoInstituicao }) {
  const [place, setPlace] = useState("");
  const [placeMode, setPlaceMode] = useState("lista"); // "lista" | "outro"
  const [bloodType, setBloodType] = useState(null);
  const [province, setProvince] = useState("Luanda");
  const [city, setCity] = useState("");
  const [cityMode, setCityMode] = useState("lista"); // "lista" | "outro"
  const [units, setUnits] = useState(1);
  const [urgency, setUrgency] = useState("alta");
  const [contactPhone, setContactPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [posted, setPosted] = useState(null);

  const canSubmit = place && bloodType && city && contactPhone;
  const [error, setError] = useState("");

  const matches = useMemo(() => {
    if (!bloodType) return [];
    const compatible = compatibleDonorTypes(bloodType);
    return donors.filter((d) => compatible.includes(d.bloodType) && d.province === province && d.available && donorIsEligible(d));
  }, [donors, bloodType, province]);

  const submit = async (e) => {
    e?.preventDefault?.();
    if (!canSubmit) {
      const missing = [];
      if (!place) missing.push("hospital/local");
      if (!bloodType) missing.push("grupo sanguíneo");
      if (!city) missing.push("cidade");
      if (!contactPhone) missing.push("telefone de contacto");
      setError(`Falta preencher: ${missing.join(", ")}.`);
      return;
    }
    setError("");
    const record = await onSubmit({ place, bloodType, province, city, units: Number(units), urgency, contactPhone, notes });
    if (!record) return;
    setPosted(record);
  };

  if (posted) {
    const shareText = buildShareText(posted, verifiedName);
    return (
      <div className="fadeUp max-w-lg mx-auto text-center py-10">
        <DropBurst />
        <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4" style={{ background: C.garnetSoft }}>
          <Siren size={26} color={C.garnet} />
        </div>
        <h2 className="text-xl font-extrabold mb-2" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
          Pedido publicado
        </h2>
        <p className="text-sm mb-1" style={{ color: C.muted }}>
          Enviado. Fica visível a todos assim que um administrador o rever e aprovar (costuma ser
          rápido). Já pode partilhar o link no WhatsApp entretanto.
        </p>
        <p className="text-sm mb-6" style={{ color: C.green }}>
          {matches.length} doador{matches.length !== 1 ? "es" : ""} compatíve{matches.length !== 1 ? "is" : ""} identificado{matches.length !== 1 ? "s" : ""} em {posted.province}.
        </p>

        <div className="text-left rounded-xl p-4 mb-4 flex items-center gap-3" style={{ background: C.garnetSoft, border: `1px solid ${C.garnet}` }}>
          <Check size={20} color={C.garnet} className="shrink-0" />
          <div className="text-xs" style={{ color: C.paper }}>
            Como está ligado à sua conta, só o senhor consegue marcar este pedido como resolvido mais
            tarde. Vai aparecer o botão "Resolvido" neste cartão quando o vir no feed.
          </div>
        </div>

        <div className="text-left rounded-xl p-4 mb-6" style={{ background: C.surface, boxShadow: "0 2px 10px rgba(0,0,0,0.35)", border: `1px solid ${C.line}` }}>
          <div className="flex items-center gap-2 mb-2" style={{ color: C.gold }}>
            <Users size={14} />
            <span className="text-xs font-bold uppercase tracking-wide" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
              Doadores compatíveis em {posted.province}
            </span>
          </div>
          {matches.length === 0 ? (
            <p className="text-xs" style={{ color: C.muted }}>
              Ainda não há doadores registados com este perfil nesta província. Partilhe o pedido no WhatsApp para alcançar mais gente.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {Object.entries(matches.reduce((acc, d) => ({ ...acc, [d.bloodType]: (acc[d.bloodType] || 0) + 1 }), {})).sort().map(([type, n]) => (
                  <span key={type} className="text-xs px-2.5 py-1 rounded-full font-semibold" style={{ background: C.garnetSoft, color: C.garnet, fontFamily: "'JetBrains Mono', monospace" }}>
                    {type} × {n}
                  </span>
                ))}
              </div>
              <p className="text-xs" style={{ color: C.muted }}>
                Estes doadores veem o seu pedido quando abrem a Mainga. Para chegar mais depressa, partilhe-o no WhatsApp.
              </p>
            </>
          )}
        </div>

        <div className="flex gap-2">
          <div className="flex-1">
            <Btn variant="gold" icon={MessageCircle} full onClick={() => shareRequest(shareText)}>Partilhar no WhatsApp</Btn>
          </div>
          <Btn variant="ghost" onClick={onDone} icon={ChevronRight}>Ver feed</Btn>
        </div>
      </div>
    );
  }

  // hospitais desta província; se o município escolhido tiver hospitais próprios, mostra só esses
  const hospitalsInMunicipio = city ? HOSPITALS.filter((h) => h.province === province && h.municipio === city) : [];
  const hospitalOptions = hospitalsInMunicipio.length > 0
    ? hospitalsInMunicipio
    : HOSPITALS.filter((h) => h.province === province);

  return (
    <div className="fadeUp max-w-lg mx-auto">
      <h2 className="text-2xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
        Publicar pedido urgente
      </h2>
      <p className="text-sm mb-6" style={{ color: C.muted }}>
        Hospital, clínica ou família: qualquer pessoa pode publicar uma necessidade.
      </p>

      {verifiedName ? (
        <div className="mb-6 rounded-xl p-3.5 flex items-center gap-3" style={{ background: C.greenSoft, border: `1px solid ${C.green}` }}>
          <ShieldCheck size={22} color={C.green} className="shrink-0" />
          <div className="text-xs" style={{ color: C.paper }}>
            Vai publicar como <strong>{verifiedName}</strong>. O seu pedido aparece com o selo <strong style={{ color: C.green }}>Verificado</strong> e no topo da lista.
          </div>
        </div>
      ) : (
        <div className="mb-6 rounded-xl p-3.5 flex items-center justify-between gap-3 flex-wrap" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
          <div className="text-xs flex-1 min-w-[200px]" style={{ color: C.muted }}>
            É um hospital, banco de sangue ou associação? Com o selo <strong style={{ color: C.green }}>Verificado</strong> os seus pedidos ganham mais confiança e destaque.
          </div>
          <button type="button" onClick={onGoInstituicao} className="text-xs font-semibold inline-flex items-center gap-1" style={{ color: C.green }}>
            Pedir o selo <ArrowRight size={12} />
          </button>
        </div>
      )}

      <div>
        <UseMyLocationButton showToast={showToast} onFound={(prov) => setProvince(prov)} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Província">
            <select
              value={province}
              onChange={(e) => {
                setProvince(e.target.value);
                // limpa a escolha de hospital se já não pertencer à nova província
                const stillValid = HOSPITALS.some((h) => h.name === place && h.province === e.target.value);
                if (!stillValid) { setPlace(""); setPlaceMode("lista"); }
                setCity("");
                setCityMode("lista");
              }}
              className={inputClass}
              style={inputStyle}
            >
              {PROVINCES.map((p) => <option key={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Município / cidade">
            {cityMode === "lista" ? (
              <select
                value={city}
                onChange={(e) => {
                  if (e.target.value === "__outro__") { setCityMode("outro"); setCity(""); }
                  else setCity(e.target.value);
                }}
                className={inputClass}
                style={inputStyle}
              >
                <option value="">Escolha…</option>
                {(MUNICIPIOS_BY_PROVINCE[province] || []).map((m) => <option key={m}>{m}</option>)}
                <option value="__outro__">Outro</option>
              </select>
            ) : (
              <div>
                <input value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} style={inputStyle} placeholder="Ex: Talatona" />
                <button type="button" onClick={() => { setCityMode("lista"); setCity(""); }} className="text-xs font-semibold mt-1.5" style={{ color: C.gold }}>
                  ← Escolher da lista
                </button>
              </div>
            )}
          </Field>
        </div>

        <Field label="Hospital / local">
          {placeMode === "lista" ? (
            <select
              value={place}
              onChange={(e) => {
                if (e.target.value === "__outro__") {
                  setPlaceMode("outro");
                  setPlace("");
                } else {
                  setPlace(e.target.value);
                }
              }}
              className={inputClass}
              style={inputStyle}
            >
              <option value="">
                {hospitalOptions.length === 0
                  ? "Nenhum hospital listado nesta província ainda"
                  : hospitalsInMunicipio.length > 0
                    ? `Escolha um hospital em ${city}…`
                    : `Escolha um hospital em ${province}…`}
              </option>
              {hospitalOptions
                .slice()
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((h) => (
                  <option key={h.name} value={h.name}>{h.name}</option>
                ))}
              <option value="__outro__">Outro (não está na lista)</option>
            </select>
          ) : (
            <div>
              <input
                value={place}
                onChange={(e) => setPlace(e.target.value)}
                className={inputClass}
                style={inputStyle}
                placeholder="Escreva o nome do hospital ou local"
              />
              <button
                type="button"
                onClick={() => { setPlaceMode("lista"); setPlace(""); }}
                className="text-xs font-semibold mt-1.5"
                style={{ color: C.gold }}
              >
                ← Escolher da lista
              </button>
            </div>
          )}
        </Field>
        <p className="text-xs -mt-3 mb-4" style={{ color: C.faint }}>
          {hospitalsInMunicipio.length > 0
            ? <>A lista mostra só hospitais de <strong style={{ color: C.muted }}>{city}</strong>. Mude o município ou a província acima para ver outros.</>
            : <>A lista mostra hospitais de <strong style={{ color: C.muted }}>{province}</strong>. Mude a província acima para ver outra região.</>}
        </p>

        <Field label="Grupo sanguíneo necessário">
          <div className="grid grid-cols-4 gap-2">
            {BLOOD_TYPES.map((t) => (
              <BloodBadge key={t} type={t} selected={bloodType === t} onClick={() => setBloodType(t)} />
            ))}
          </div>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Unidades necessárias">
            <input type="number" min={1} value={units} onChange={(e) => setUnits(e.target.value)} className={inputClass} style={inputStyle} />
          </Field>
          <Field label="Urgência">
            <select value={urgency} onChange={(e) => setUrgency(e.target.value)} className={inputClass} style={inputStyle}>
              <option value="critica">Crítica: agora</option>
              <option value="alta">Alta: hoje</option>
              <option value="moderada">Moderada: esta semana</option>
            </select>
          </Field>
        </div>

        <Field label="Telefone de contacto">
          <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className={inputClass} style={inputStyle} placeholder="+244 9XX XXX XXX" />
        </Field>
        <p className="text-xs -mt-3 mb-2" style={{ color: C.gold }}>
          Coloque sempre o indicativo do país antes do número (ex: <strong>+244</strong> Angola, <strong>+351</strong> Portugal, <strong>+49</strong> Alemanha, <strong>+31</strong> Países Baixos). Sem isso, quem quiser ajudar pelo WhatsApp não consegue abrir a conversa.
        </p>
        <p className="text-[11px] -mt-3 mb-4" style={{ color: C.faint }}>
          Máximo de {RATE_LIMIT_MAX} pedidos por número em 24 horas, para travar spam.
        </p>

        <Field label="Notas (opcional)">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={inputClass} style={inputStyle} placeholder="Ex: cirurgia agendada para amanhã de manhã" />
        </Field>

        {bloodType && province && (
          <div className="mb-5 text-xs flex items-center gap-1.5" style={{ color: C.green }}>
            <Users size={13} /> {matches.length} doador{matches.length !== 1 ? "es" : ""} compatíve{matches.length !== 1 ? "is" : ""} já em {province}
          </div>
        )}

        {error && (
          <p className="text-xs mb-3 flex items-center gap-1.5" style={{ color: C.garnet }}>
            <ShieldAlert size={13} /> {error}
          </p>
        )}
        <Btn type="button" full variant="gold" icon={Siren} onClick={submit}>
          Publicar pedido
        </Btn>
      </div>
    </div>
  );
}

/* ---------- REDEFINIR SENHA ---------- */
function ResetPassword({ onSave }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (pw.length < 6) return setError("A senha deve ter pelo menos 6 caracteres.");
    if (pw !== pw2) return setError("As duas senhas não são iguais.");
    setError("");
    setSaving(true);
    await onSave(pw);
    setSaving(false);
  };

  return (
    <form onSubmit={submit} className="fadeUp max-w-sm mx-auto py-10">
      <h2 className="text-2xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
        Nova senha
      </h2>
      <p className="text-sm mb-6" style={{ color: C.muted }}>Escolha a senha que vai usar para entrar na Mainga.</p>
      <Field label="Nova senha">
        <input type={show ? "text" : "password"} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={inputClass} style={inputStyle} />
      </Field>
      <Field label="Repita a senha">
        <input type={show ? "text" : "password"} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className={inputClass} style={inputStyle} />
      </Field>
      <label className="flex items-center gap-2 mb-4 text-xs cursor-pointer" style={{ color: C.muted }}>
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} style={{ accentColor: C.garnet }} />
        Mostrar senhas
      </label>
      {error && <p className="text-xs mb-3" style={{ color: C.garnet }}>{error}</p>}
      <Btn full type="submit" disabled={saving || !pw || !pw2}>{saving ? "A guardar…" : "Guardar nova senha"}</Btn>
    </form>
  );
}

/* ---------- ADMIN ---------- */
/* ---------- CARTAZ PARA IMPRIMIR (instituições verificadas) ---------- */
// Código QR de https://doarmainga.com (29x29, sem margem). Se o endereço do site mudar, é preciso gerar outro.
const SITE_QR = ["00000000000000000000000000000", "00000000000000000000000000000", "00111111100010001100111111100", "00100000100100010110100000100", "00101110101001000100101110100", "00101110100100100100101110100", "00101110100100111100101110100", "00100000100011101100100000100", "00111111101010101010111111100", "00000000001001010010000000000", "00111011111000110111100010000", "00011111001101110011100000100", "00111110111011111001001011100", "00010001000110111100100001000", "00011100110011010111100101100", "00011100000011000011100100100", "00101010101100010000110011100", "00010001010111011100001001000", "00110100100100110011111100000", "00000000001111100110001101100", "00111111101011100110101101100", "00100000101010111010001101100", "00101110101111001011111101100", "00101110100101000000011110000", "00101110101100010101001000100", "00100000101011000111001101000", "00111111101110100110010001100", "00000000000000000000000000000", "00000000000000000000000000000"];

function wrapLines(g, text, maxWidth) {
  const words = text.split(" ");
  const lines = [];
  let line = "";
  words.forEach((w) => {
    const test = line ? `${line} ${w}` : w;
    if (g.measureText(test).width > maxWidth && line) { lines.push(line); line = w; } else { line = test; }
  });
  if (line) lines.push(line);
  return lines;
}

function drawPoster(canvas, { institutionName, mode, flag }) {
  const W = 2100, H = 2970;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  const F = "'Bricolage Grotesque', 'Inter', 'Helvetica Neue', Arial, sans-serif";
  const INK = "#1A1210";

  g.fillStyle = "#FFFFFF";
  g.fillRect(0, 0, W, H);

  // faixa de topo
  g.fillStyle = C.garnet;
  g.fillRect(0, 0, W, 420);
  g.textBaseline = "alphabetic";
  g.textAlign = "left";
  g.font = `800 150px ${F}`;
  const wordW = g.measureText("Mainga").width;
  const startX = (W - (wordW + 50 + 200)) / 2;
  g.fillStyle = "#FFFFFF";
  g.fillText("Mainga", startX, 235);
  if (flag) {
    g.save();
    roundRectPath(g, startX + wordW + 50, 135, 200, 133, 14);
    g.clip();
    g.drawImage(flag, startX + wordW + 50, 135, 200, 133);
    g.restore();
  }
  g.textAlign = "center";
  g.font = `600 56px ${F}`;
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.fillText("Doar sangue em Angola", W / 2, 340);

  // frase principal
  g.fillStyle = INK;
  g.font = `800 168px ${F}`;
  const [l1, l2] = mode === "precisa"
    ? ["Precisa de sangue?", "Encontre doadores."]
    : ["Aqui doa-se sangue.", "Registe-se na Mainga."];
  g.fillText(l1, W / 2, 700);
  g.fillStyle = C.garnet;
  g.fillText(l2, W / 2, 890);

  // instituição
  g.fillStyle = INK;
  let size = 84;
  const name = institutionName || "A sua instituição";
  do { g.font = `700 ${size}px ${F}`; size -= 4; } while (g.measureText(name).width > 1800 && size > 40);
  g.fillText(name, W / 2, 1040);

  // selo verificado (a cápsula ajusta-se ao texto)
  g.font = `700 46px ${F}`;
  const pillText = "Instituição verificada pela Mainga";
  const pillW = Math.ceil(g.measureText(pillText).width) + 190, pillH = 92, pillX = (W - pillW) / 2, pillY = 1085;
  roundRectPath(g, pillX, pillY, pillW, pillH, 46);
  g.fillStyle = "#E3F4E8";
  g.fill();
  g.strokeStyle = "#1F8A4C";
  g.lineWidth = 4;
  g.stroke();
  g.lineWidth = 9;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.beginPath();
  g.moveTo(pillX + 50, pillY + 48);
  g.lineTo(pillX + 72, pillY + 70);
  g.lineTo(pillX + 112, pillY + 26);
  g.stroke();
  g.fillStyle = "#1F8A4C";
  g.textAlign = "left";
  g.fillText(pillText, pillX + 140, pillY + 62);
  g.textAlign = "center";

  // código QR (grande, com margem branca à volta para ler bem)
  const box = 980, bx = (W - box) / 2, by = 1245;
  roundRectPath(g, bx, by, box, box, 44);
  g.fillStyle = "#FFFFFF";
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 12;
  g.stroke();
  const n = SITE_QR.length;
  const quiet = 2;
  const cell = Math.floor((box - 40) / (n + quiet * 2));
  const qrSize = cell * n;
  const qx = bx + (box - qrSize) / 2, qy = by + (box - qrSize) / 2;
  g.fillStyle = "#000000";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (SITE_QR[r][c] === "1") g.fillRect(qx + c * cell, qy + r * cell, cell, cell);
    }
  }

  g.fillStyle = INK;
  g.font = `600 62px ${F}`;
  g.fillText("Aponte a câmara do telemóvel", W / 2, 2305);
  g.fillStyle = C.garnet;
  g.font = `800 92px ${F}`;
  g.fillText("doarmainga.com", W / 2, 2415);

  // 3 passos
  const steps = [["1", "Registe-se", "em 2 minutos"], ["2", "Receba avisos", "de pedidos perto de si"], ["3", "Salve vidas", "com uma doação"]];
  steps.forEach(([num, a, b], i) => {
    const cx = 350 + i * 700;
    g.beginPath();
    g.arc(cx, 2540, 48, 0, Math.PI * 2);
    g.fillStyle = C.garnet;
    g.fill();
    g.fillStyle = "#FFFFFF";
    g.font = `800 56px ${F}`;
    g.fillText(num, cx, 2560);
    g.fillStyle = INK;
    g.font = `700 54px ${F}`;
    g.fillText(a, cx, 2650);
    g.fillStyle = "#5B4B44";
    g.font = `500 42px ${F}`;
    g.fillText(b, cx, 2706);
  });

  g.fillStyle = "#5B4B44";
  g.font = `500 44px ${F}`;
  wrapLines(g, "Gratuito para doadores e famílias. Feito para que nenhuma família perca alguém por falta de sangue.", 1700).forEach((line, i) => {
    g.fillText(line, W / 2, 2822 + i * 58);
  });
}

function PosterMaker({ institution }) {
  const canvasRef = useRef(null);
  const flagRef = useRef(null);
  const [mode, setMode] = useState(["banco_de_sangue", "hospital"].includes(institution.kind) ? "doa" : "precisa");
  const [flagReady, setFlagReady] = useState(false);

  useEffect(() => {
    const img = new Image();
    img.onload = () => { flagRef.current = img; setFlagReady(true); };
    img.src = "/flag-angola.jpg";
  }, []);

  useEffect(() => {
    const draw = () => canvasRef.current && drawPoster(canvasRef.current, { institutionName: institution.name, mode, flag: flagRef.current });
    draw();
    try { document.fonts?.load("800 150px 'Bricolage Grotesque'").then(draw).catch(() => {}); } catch { /* sem problema */ }
  }, [institution.name, mode, flagReady]);

  const download = () => {
    canvasRef.current.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "cartaz-mainga.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, "image/png");
  };

  const printIt = () => {
    const url = canvasRef.current.toDataURL("image/png");
    const w = window.open("", "_blank");
    if (!w) { download(); return; }
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Cartaz Mainga</title><style>@page{size:A4;margin:0}html,body{margin:0;background:#fff}img{width:100%;display:block}</style></head><body><img alt="Cartaz Mainga"></body></html>');
    w.document.close();
    const img = w.document.querySelector("img");
    const go = () => { try { w.focus(); w.print(); } catch { /* sem problema */ } };
    img.onload = go;
    img.src = url;
    if (img.complete) go();
  };

  return (
    <div className="rounded-2xl p-5 sm:p-6 grid md:grid-cols-[minmax(0,260px)_1fr] gap-6 items-start" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
      <div className="mx-auto w-full" style={{ maxWidth: 260 }}>
        <canvas
          ref={canvasRef}
          className="w-full rounded-lg"
          style={{ aspectRatio: "2100 / 2970", boxShadow: "0 10px 34px rgba(0,0,0,0.55)", background: "#fff" }}
          aria-label="Pré-visualização do cartaz A4"
        />
      </div>
      <div>
        <h3 className="text-lg font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Cartaz para colar no seu hospital</h3>
        <p className="text-sm mb-4" style={{ color: C.muted }}>
          Folha A4, pronta a imprimir, com o nome da vossa instituição, o selo Verificado e um código QR que leva ao site. Quem passa na sala de espera só precisa de apontar o telemóvel.
        </p>
        <div className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>Mensagem do cartaz</div>
        <div className="flex gap-2 flex-wrap mb-5">
          {[["doa", "Aqui doa-se sangue"], ["precisa", "Precisa de sangue?"]].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setMode(id)}
              aria-pressed={mode === id}
              className="px-4 py-2 rounded-full text-sm font-semibold"
              style={{ background: mode === id ? C.garnetSoft : "transparent", color: mode === id ? C.garnet : C.muted, border: `1px solid ${mode === id ? C.garnet : C.line}` }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex gap-2 flex-wrap">
          <Btn icon={FileCheck2} onClick={printIt}>Imprimir</Btn>
          <Btn variant="ghost" onClick={download}>Descarregar imagem</Btn>
        </div>
        <p className="text-xs mt-4" style={{ color: C.faint }}>Imprima em branco e preto ou a cores. O código QR funciona nos dois. Use "Aqui doa-se sangue" só se a vossa instituição faz colheitas.</p>
      </div>
    </div>
  );
}

function Stepper({ step, rejected }) {
  const steps = [
    ["Candidatura enviada", FileCheck2],
    ["A equipa verifica os dados", Clock],
    [rejected ? "Não aprovada" : "Selo Verificado", rejected ? X : ShieldCheck],
  ];
  return (
    <div className="flex items-start justify-between gap-2 mb-8">
      {steps.map(([label, Icon], i) => {
        const done = i < step;
        const current = i === step;
        const color = rejected && i === 2 ? C.garnet : done || (current && i === 2) ? C.green : current ? C.gold : C.faint;
        return (
          <div key={label} className="flex-1 flex flex-col items-center text-center relative">
            {i > 0 && (
              <div className="absolute top-5 right-1/2 w-full h-0.5" style={{ background: i <= step ? C.green : C.line, zIndex: 0 }} />
            )}
            <div className="relative z-10 w-10 h-10 rounded-full flex items-center justify-center" style={{ background: C.surface, border: `2px solid ${color}`, color }}>
              {done ? <Check size={18} /> : <Icon size={18} />}
            </div>
            <span className="text-[11px] mt-2 font-semibold leading-tight" style={{ color: i <= step ? C.paper : C.faint }}>{label}</span>
          </div>
        );
      })}
    </div>
  );
}

const EMPTY_INSTITUTION_FORM = {
  name: "", kind: "banco_de_sangue", province: "Luanda", municipio: "", address: "",
  responsible_name: "", responsible_role: "", contact_phone: "", contact_email: "",
  license_number: "", website: "", declaration: false,
};

function Instituicao({ myInstitution, donors, onApply, onResubmit, onReveal, onGoPublicar }) {
  const [form, setForm] = useState(() =>
    myInstitution
      ? {
          ...EMPTY_INSTITUTION_FORM,
          name: myInstitution.name, kind: myInstitution.kind, province: myInstitution.province,
          municipio: myInstitution.municipio || "", address: myInstitution.address,
          responsible_name: myInstitution.responsibleName, responsible_role: myInstitution.responsibleRole,
          contact_phone: myInstitution.contactPhone || "", contact_email: myInstitution.contactEmail || "",
          license_number: myInstitution.licenseNumber, website: myInstitution.website,
        }
      : EMPTY_INSTITUTION_FORM
  );
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [revealed, setRevealed] = useState({});
  const [editing, setEditing] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (form.name.trim().length < 3) return setError("Indique o nome completo da instituição.");
    if (form.responsible_name.trim().length < 3) return setError("Indique o nome do responsável que nos vai atender.");
    if (form.contact_phone.trim().length < 6) return setError("Indique um telefone de contacto onde possamos ligar.");
    if (!form.license_number.trim() && !form.website.trim()) {
      return setError("Para confirmarmos que a instituição é real, indique o NIF/alvará ou o link de uma página oficial (site, Facebook, Instagram).");
    }
    if (!form.declaration) return setError("Confirme a declaração no fim do formulário.");
    setError("");
    setSending(true);
    const row = {
      name: form.name.trim(),
      kind: form.kind,
      province: form.province,
      municipio: form.municipio.trim() || null,
      address: form.address.trim() || null,
      responsible_name: form.responsible_name.trim(),
      responsible_role: form.responsible_role.trim() || null,
      contact_phone: form.contact_phone.trim(),
      contact_email: form.contact_email.trim() || null,
      license_number: form.license_number.trim() || null,
      website: form.website.trim() || null,
    };
    const ok = myInstitution ? await onResubmit(myInstitution.id, row) : await onApply(row);
    setSending(false);
    if (ok) setEditing(false);
  };

  const renderForm = () => (
    <>
      <div className="rounded-xl p-4 mb-6" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
        <div className="text-xs font-bold uppercase tracking-wide mb-2" style={{ color: C.gold, fontFamily: "'JetBrains Mono', monospace" }}>O que vai precisar</div>
        <ul className="text-xs space-y-1.5" style={{ color: C.muted }}>
          <li className="flex gap-2"><Check size={13} color={C.green} className="shrink-0 mt-0.5" /> Nome e contacto de um responsável que possamos ligar</li>
          <li className="flex gap-2"><Check size={13} color={C.green} className="shrink-0 mt-0.5" /> O NIF/alvará, ou o link de uma página oficial da instituição</li>
          <li className="flex gap-2"><Check size={13} color={C.green} className="shrink-0 mt-0.5" /> Cerca de 3 minutos. A resposta chega aqui, nesta página</li>
        </ul>
      </div>

      <h3 className="text-sm font-bold mb-3" style={{ color: C.paper }}>1. A instituição</h3>
      <Field label="Nome da instituição">
        <input value={form.name} onChange={(e) => set("name", e.target.value)} className={inputClass} style={inputStyle} placeholder="Ex: Banco de Sangue do Hospital X" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tipo">
          <select value={form.kind} onChange={(e) => set("kind", e.target.value)} className={inputClass} style={inputStyle}>
            {Object.entries(INSTITUTION_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
        <Field label="Província">
          <select value={form.province} onChange={(e) => set("province", e.target.value)} className={inputClass} style={inputStyle}>
            {PROVINCES.map((p) => <option key={p}>{p}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Município (opcional)">
          <input value={form.municipio} onChange={(e) => set("municipio", e.target.value)} className={inputClass} style={inputStyle} placeholder="Ex: Talatona" />
        </Field>
        <Field label="Morada (opcional)">
          <input value={form.address} onChange={(e) => set("address", e.target.value)} className={inputClass} style={inputStyle} placeholder="Rua / bairro" />
        </Field>
      </div>

      <h3 className="text-sm font-bold mb-3 mt-2" style={{ color: C.paper }}>2. Quem responde pela instituição</h3>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nome do responsável">
          <input value={form.responsible_name} onChange={(e) => set("responsible_name", e.target.value)} className={inputClass} style={inputStyle} placeholder="Nome completo" />
        </Field>
        <Field label="Cargo (opcional)">
          <input value={form.responsible_role} onChange={(e) => set("responsible_role", e.target.value)} className={inputClass} style={inputStyle} placeholder="Ex: Directora clínica" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Telefone">
          <input value={form.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} className={inputClass} style={inputStyle} placeholder="+244 9XX XXX XXX" inputMode="tel" />
        </Field>
        <Field label="Email (opcional)">
          <input value={form.contact_email} onChange={(e) => set("contact_email", e.target.value)} className={inputClass} style={inputStyle} placeholder="instituicao@email.com" inputMode="email" />
        </Field>
      </div>

      <h3 className="text-sm font-bold mb-3 mt-2" style={{ color: C.paper }}>3. Prova de que existe</h3>
      <p className="text-xs mb-3" style={{ color: C.faint }}>Basta um dos dois, mas ajuda se indicar ambos.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="NIF ou nº de alvará">
          <input value={form.license_number} onChange={(e) => set("license_number", e.target.value)} className={inputClass} style={inputStyle} placeholder="Ex: 5417XXXXXX" />
        </Field>
        <Field label="Site ou página oficial">
          <input value={form.website} onChange={(e) => set("website", e.target.value)} className={inputClass} style={inputStyle} placeholder="https://" inputMode="url" />
        </Field>
      </div>

      <label className="flex items-start gap-2.5 mb-4 cursor-pointer">
        <input type="checkbox" checked={form.declaration} onChange={(e) => set("declaration", e.target.checked)} className="mt-0.5" style={{ accentColor: C.green }} />
        <span className="text-xs" style={{ color: C.muted }}>
          Declaro que os dados são verdadeiros e que represento esta instituição. Sei que o selo pode ser retirado se os pedidos publicados não forem reais.
        </span>
      </label>

      <p className="text-xs mb-4" style={{ color: C.faint }}>
        Estes dados ficam privados: só a equipa da Mainga os vê, para confirmar a identidade antes de dar o selo.
      </p>
      {error && <p className="text-xs mb-3" style={{ color: C.garnet }}>{error}</p>}
      <Btn full onClick={submit} disabled={sending} icon={ShieldCheck}>
        {sending ? "A enviar…" : myInstitution ? "Reenviar candidatura" : "Enviar candidatura"}
      </Btn>
    </>
  );

  if (!myInstitution) {
    return (
      <div className="fadeUp max-w-lg mx-auto">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: C.greenSoft, border: `1px solid ${C.green}` }}>
            <Building2 size={24} color={C.green} />
          </div>
          <h2 className="text-2xl font-extrabold" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Para instituições</h2>
        </div>
        <p className="text-sm mb-6" style={{ color: C.muted }}>
          Bancos de sangue, hospitais, clínicas e associações podem tornar-se parceiros da Mainga. Depois de verificados, os vossos pedidos aparecem com o selo <VerifiedSeal compact /> e no topo da lista, e a instituição fica disponível para os doadores escolherem ao registar-se.
        </p>
        <Stepper step={0} />
        {renderForm()}
      </div>
    );
  }

  if (myInstitution.status === "pendente") {
    return (
      <div className="fadeUp max-w-md mx-auto py-8">
        <Stepper step={1} />
        <div className="text-center">
          <h2 className="text-xl font-extrabold mb-2">Candidatura em análise</h2>
          <p className="text-sm mb-5" style={{ color: C.muted }}>
            Recebemos a candidatura de <strong style={{ color: C.paper }}>{myInstitution.name}</strong>. A equipa vai ligar para {myInstitution.responsibleName ? <strong style={{ color: C.paper }}>{myInstitution.responsibleName}</strong> : "o contacto indicado"} e confirmar os dados. Volte a esta página para ver a resposta.
          </p>
        </div>
        <div className="rounded-xl p-4 text-xs" style={{ background: C.surface, border: `1px solid ${C.line}`, color: C.muted }}>
          Enquanto espera, mantenha o telefone <strong style={{ color: C.paper }}>{myInstitution.contactPhone}</strong> atendível. Os pedidos que publicar agora ainda não têm o selo.
        </div>
      </div>
    );
  }

  if (myInstitution.status === "rejeitada") {
    return (
      <div className="fadeUp max-w-lg mx-auto py-8">
        <Stepper step={2} rejected />
        <div className="text-center mb-6">
          <h2 className="text-xl font-extrabold mb-2">Candidatura não aprovada</h2>
          <p className="text-sm" style={{ color: C.muted }}>
            Não foi possível aprovar a candidatura de <strong style={{ color: C.paper }}>{myInstitution.name}</strong>.
          </p>
        </div>
        {myInstitution.rejectionReason && (
          <div className="rounded-xl p-4 mb-5 text-sm" style={{ background: C.garnetSoft, border: `1px solid ${C.garnet}`, color: C.paper }}>
            <div className="text-xs font-bold uppercase tracking-wide mb-1" style={{ color: C.garnet, fontFamily: "'JetBrains Mono', monospace" }}>Motivo</div>
            {myInstitution.rejectionReason}
          </div>
        )}
        {editing ? (
          renderForm()
        ) : (
          <Btn full variant="ghost" onClick={() => setEditing(true)}>Corrigir os dados e reenviar</Btn>
        )}
      </div>
    );
  }

  // aprovada: painel
  const mine = donors.filter((d) => d.institutionId === myInstitution.id);
  const eligibleNow = mine.filter((d) => donorIsEligible(d)).length;
  const byType = {};
  mine.forEach((d) => { byType[d.bloodType] = (byType[d.bloodType] || 0) + 1; });

  const reveal = async (d) => {
    const r = await onReveal(d.id);
    if (r) setRevealed((prev) => ({ ...prev, [d.id]: r.phone }));
  };

  return (
    <div className="fadeUp max-w-3xl mx-auto">
      <div className="flex items-center gap-2 flex-wrap mb-1">
        <h2 className="text-2xl font-extrabold" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>{myInstitution.name}</h2>
        <VerifiedSeal />
      </div>
      <div className="rounded-xl p-4 my-5 flex items-center justify-between gap-3 flex-wrap" style={{ background: C.greenSoft, border: `1px solid ${C.green}` }}>
        <div className="flex items-center gap-3 flex-1 min-w-[220px]">
          <ShieldCheck size={26} color={C.green} className="shrink-0" />
          <div className="text-xs" style={{ color: C.paper }}>
            A vossa instituição está <strong>verificada</strong>. Os pedidos que publicarem aparecem com o selo e no topo da lista.
          </div>
        </div>
        <Btn variant="gold" icon={Radio} onClick={onGoPublicar}>Publicar pedido verificado</Btn>
      </div>
      <h3 className="text-sm font-bold uppercase tracking-wide mb-3 mt-2" style={{ color: C.gold, fontFamily: "'JetBrains Mono', monospace" }}>Material para a sua instituição</h3>
      <PosterMaker institution={myInstitution} />
      <div className="mt-3 mb-8">
        <Btn
          variant="subtle"
          icon={Send}
          onClick={() => shareRequest(`A ${myInstitution.name} está na Mainga, a plataforma gratuita que liga quem precisa de sangue a quem pode doar. Registe-se como doador e escolha "${myInstitution.name}": ${SITE_URL}`)}
        >
          Convidar os nossos doadores pelo WhatsApp
        </Btn>
      </div>

      <p className="text-sm mb-6" style={{ color: C.muted }}>
        Aqui aparecem os doadores que escolheram a vossa instituição ao registarem-se na Mainga. Peçam aos vossos doadores para se registarem em doarmainga.com e escolherem "{myInstitution.name}".
      </p>

      <div className="grid grid-cols-2 gap-3 mb-6">
        <StatCard label="Doadores ligados" value={mine.length} tone="garnet" />
        <StatCard label="Elegíveis agora" value={eligibleNow} tone="green" />
      </div>

      {mine.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-6">
          {Object.entries(byType).sort().map(([type, n]) => (
            <span key={type} className="text-xs px-2.5 py-1 rounded-full font-semibold" style={{ background: C.garnetSoft, color: C.garnet }}>
              {type}: {n}
            </span>
          ))}
        </div>
      )}

      {mine.length === 0 ? (
        <p className="text-sm py-8 text-center" style={{ color: C.muted }}>Ainda nenhum doador escolheu esta instituição.</p>
      ) : (
        <div className="space-y-2">
          {mine.map((d) => {
            const eligible = donorIsEligible(d);
            const eligDate = donorEligibleDate(d.lastDonationDate, d.sex);
            return (
              <div key={d.id} className="rounded-xl p-3.5 flex items-center justify-between gap-3 flex-wrap" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-sm shrink-0" style={{ background: C.garnetSoft, color: C.garnet, fontFamily: "'JetBrains Mono', monospace" }}>
                    {d.bloodType}
                  </div>
                  <div>
                    <div className="text-sm font-bold" style={{ color: C.paper }}>{d.name}</div>
                    <div className="text-xs" style={{ color: C.muted }}>
                      {d.diaspora ? "Diáspora" : `${d.city ? d.city + ", " : ""}${d.province}`}
                      {d.lastDonationDate ? ` · última doação ${new Date(d.lastDonationDate).toLocaleDateString("pt-PT")}` : ""}
                    </div>
                    <div className="text-xs mt-0.5" style={{ color: eligible ? C.green : C.gold }}>
                      {eligible ? "Elegível para doar" : `Elegível a partir de ${eligDate.toLocaleDateString("pt-PT")}`}
                    </div>
                  </div>
                </div>
                {revealed[d.id] ? (
                  <a href={`tel:${revealed[d.id]}`} className="text-sm font-semibold" style={{ color: C.gold }}>{revealed[d.id]}</a>
                ) : (
                  <Btn variant="subtle" icon={Phone} onClick={() => reveal(d)}>Revelar contacto</Btn>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function InstitutionReview({ institutions, onSetStatus }) {
  const [filter, setFilter] = useState("pendente");
  const [rejecting, setRejecting] = useState(null); // id
  const [reason, setReason] = useState("");
  const counts = { pendente: 0, aprovada: 0, rejeitada: 0 };
  institutions.forEach((i) => { counts[i.status] = (counts[i.status] || 0) + 1; });
  const list = institutions.filter((i) => i.status === filter).sort((a, b) => b.createdAt - a.createdAt);
  const FILTERS = [["pendente", "Por analisar"], ["aprovada", "Verificadas"], ["rejeitada", "Rejeitadas"]];

  const check = (ok, label) => (
    <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full" style={{ background: ok ? C.greenSoft : "rgba(166,150,141,0.12)", color: ok ? C.green : C.faint }}>
      {ok ? <Check size={10} /> : <X size={10} />} {label}
    </span>
  );

  return (
    <div>
      <div className="flex gap-2 mb-4 flex-wrap">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            onClick={() => setFilter(id)}
            className="px-3 py-1.5 rounded-full text-xs font-semibold"
            style={{ background: filter === id ? C.surfaceRaised : "transparent", color: filter === id ? C.paper : C.muted, border: `1px solid ${filter === id ? C.garnet : C.line}` }}
          >
            {label} ({counts[id] || 0})
          </button>
        ))}
      </div>

      {list.length === 0 && <p className="text-sm py-8 text-center" style={{ color: C.muted }}>Nada nesta lista.</p>}

      <div className="space-y-3">
        {list.map((i) => (
          <div key={i.id} className="rounded-xl p-4" style={{ background: C.surface, border: `1px solid ${C.line}` }}>
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className="font-bold" style={{ color: C.paper }}>{i.name}</span>
              {i.status === "aprovada" && <VerifiedSeal compact />}
              {i.status === "pendente" && <Badge tone="gold">por analisar</Badge>}
              {i.status === "rejeitada" && <Badge tone="garnet">rejeitada</Badge>}
            </div>
            <div className="text-xs mb-3" style={{ color: C.muted }}>
              {INSTITUTION_KINDS[i.kind] || i.kind} · {i.municipio ? `${i.municipio}, ` : ""}{i.province}{i.address ? ` · ${i.address}` : ""}
            </div>

            <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1 text-xs mb-3" style={{ color: C.muted }}>
              <div>Responsável: <span style={{ color: C.paper }}>{i.responsibleName || "não indicado"}{i.responsibleRole ? ` (${i.responsibleRole})` : ""}</span></div>
              <div>Telefone: <a href={`tel:${i.contactPhone}`} style={{ color: C.gold }}>{i.contactPhone}</a>{i.contactEmail ? ` · ${i.contactEmail}` : ""}</div>
              <div>NIF/alvará: <span style={{ color: C.paper }}>{i.licenseNumber || "não indicado"}</span></div>
              <div className="truncate">Página: {i.website ? <a href={/^https?:/i.test(i.website) ? i.website : `https://${i.website}`} target="_blank" rel="noopener noreferrer" style={{ color: C.gold }}>{i.website}</a> : <span style={{ color: C.paper }}>não indicada</span>}</div>
            </div>

            <div className="flex flex-wrap gap-1.5 mb-3">
              {check(!!i.responsibleName, "responsável")}
              {check(!!i.licenseNumber, "NIF/alvará")}
              {check(!!i.website, "página oficial")}
            </div>

            {i.status === "rejeitada" && i.rejectionReason && (
              <div className="text-xs mb-3" style={{ color: C.garnet }}>Motivo: {i.rejectionReason}</div>
            )}

            {rejecting === i.id ? (
              <div>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                  placeholder="Motivo (a instituição vai ver isto). Ex: não conseguimos confirmar o NIF."
                  className={inputClass}
                  style={inputStyle}
                />
                <div className="flex gap-2 mt-2">
                  <Btn variant="primary" onClick={() => { onSetStatus(i.id, "rejeitada", reason.trim()); setRejecting(null); setReason(""); }}>Confirmar rejeição</Btn>
                  <Btn variant="ghost" onClick={() => { setRejecting(null); setReason(""); }}>Cancelar</Btn>
                </div>
              </div>
            ) : (
              <div className="flex gap-2 flex-wrap">
                {i.status !== "aprovada" && <Btn variant="primary" icon={ShieldCheck} onClick={() => onSetStatus(i.id, "aprovada")}>Aprovar e dar selo</Btn>}
                {i.status !== "rejeitada" && (
                  <Btn variant="ghost" onClick={() => setRejecting(i.id)}>{i.status === "aprovada" ? "Retirar selo" : "Rejeitar"}</Btn>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Admin({ isAdmin, donors, requests, verifiedRequesters, institutions = [], thanks = [], onApproveThanks, onDeleteThanks, onSetInstitutionStatus, onDeleteDonor, onDeleteRequest, onApproveRequest, onAddVerifiedRequester }) {
  const [tab, setTab] = useState("doadores");
  const [confirmId, setConfirmId] = useState(null);
  const [institutionInput, setInstitutionInput] = useState({});

  if (!isAdmin) {
    return (
      <div className="fadeUp max-w-sm mx-auto text-center py-16">
        <Lock size={24} color={C.muted} className="mx-auto mb-4" />
        <h2 className="text-xl font-extrabold" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
          Sem permissão
        </h2>
      </div>
    );
  }

  const list = tab === "doadores" ? donors : tab === "pedidos" ? requests : [];
  const pendingCount = requests.filter((r) => !r.approved && r.status === "aberto").length;

  const bloodTypeData = BLOOD_TYPES.map((t) => ({
    tipo: t,
    doadores: donors.filter((d) => d.bloodType === t).length,
  }));
  const provinceData = Object.entries(
    donors.filter((d) => !d.diaspora).reduce((acc, d) => {
      acc[d.province] = (acc[d.province] || 0) + 1;
      return acc;
    }, {})
  )
    .map(([provincia, doadores]) => ({ provincia, doadores }))
    .sort((a, b) => b.doadores - a.doadores)
    .slice(0, 8);
  const requestsResolved = requests.filter((r) => r.status === "resolvido").length;
  const requestsOpen = requests.filter((r) => r.status === "aberto" && r.approved).length;

  return (
    <div className="fadeUp">
      <h2 className="text-2xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>
        Painel administrador
      </h2>
      <p className="text-sm mb-6" style={{ color: C.muted }}>
        Gestão directa de registos. Usar com cuidado: esta acção não tem "desfazer". Para apagar tudo
        de uma vez, use o Table Editor no painel do Supabase.
      </p>

      <div className="flex gap-2 mb-4 flex-wrap">
        <button
          onClick={() => setTab("doadores")}
          className="px-3 py-1.5 rounded-full text-sm font-medium"
          style={{ background: tab === "doadores" ? C.garnetSoft : "transparent", color: tab === "doadores" ? C.garnet : C.muted }}
        >
          Doadores ({donors.length})
        </button>
        <button
          onClick={() => setTab("pedidos")}
          className="px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5"
          style={{ background: tab === "pedidos" ? C.garnetSoft : "transparent", color: tab === "pedidos" ? C.garnet : C.muted }}
        >
          Pedidos ({requests.length})
          {pendingCount > 0 && <Badge tone="gold">{pendingCount} por aprovar</Badge>}
        </button>
        <button
          onClick={() => setTab("instituicoes")}
          className="px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5"
          style={{ background: tab === "instituicoes" ? C.garnetSoft : "transparent", color: tab === "instituicoes" ? C.garnet : C.muted }}
        >
          Instituições ({institutions.length})
          {institutions.filter((i) => i.status === "pendente").length > 0 && (
            <Badge tone="gold">{institutions.filter((i) => i.status === "pendente").length} por analisar</Badge>
          )}
        </button>
        <button
          onClick={() => setTab("mural")}
          className="px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5"
          style={{ background: tab === "mural" ? C.garnetSoft : "transparent", color: tab === "mural" ? C.garnet : C.muted }}
        >
          Mural ({thanks.length})
          {thanks.filter((t) => !t.approved).length > 0 && <Badge tone="gold">{thanks.filter((t) => !t.approved).length} por rever</Badge>}
        </button>
        <button
          onClick={() => setTab("estatisticas")}
          className="px-3 py-1.5 rounded-full text-sm font-medium"
          style={{ background: tab === "estatisticas" ? C.garnetSoft : "transparent", color: tab === "estatisticas" ? C.garnet : C.muted }}
        >
          Estatísticas
        </button>
      </div>

      {tab === "instituicoes" ? (
        <InstitutionReview institutions={institutions} onSetStatus={onSetInstitutionStatus} />
      ) : tab === "mural" ? (
        <div className="space-y-3">
          {thanks.length === 0 && <p className="text-sm" style={{ color: C.muted }}>Ainda não há mensagens no mural.</p>}
          {[...thanks].sort((a, b) => Number(a.approved) - Number(b.approved) || b.createdAt - a.createdAt).map((m) => (
            <div key={m.id} className="rounded-xl p-4" style={{ background: C.surface, border: `1px solid ${m.approved ? C.line : C.gold}` }}>
              <p className="text-sm" style={{ color: C.paper }}>«{m.message}»</p>
              <div className="text-xs mt-2 flex items-center gap-2 flex-wrap" style={{ color: C.muted }}>
                <Badge tone={m.approved ? "green" : "gold"}>{m.approved ? "Publicada" : "Por rever"}</Badge>
                <span>{THANKS_KINDS[m.kind] || m.kind} · {m.name}{m.province ? `, ${m.province}` : ""} · {timeAgo(m.createdAt)}</span>
              </div>
              <div className="flex gap-2 mt-3">
                {!m.approved && <Btn variant="primary" onClick={() => onApproveThanks(m.id)} icon={Check}>Aprovar</Btn>}
                <Btn variant="ghost" onClick={() => onDeleteThanks(m.id)} icon={X}>Apagar</Btn>
              </div>
            </div>
          ))}
        </div>
      ) : tab === "estatisticas" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-3 gap-3">
            <StatCard label="Doadores" value={donors.length} tone="green" />
            <StatCard label="Pedidos abertos" value={requestsOpen} tone="garnet" />
            <StatCard label="Pedidos resolvidos" value={requestsResolved} tone="gold" />
          </div>

          <div className="rounded-xl p-4" style={{ background: C.surface, boxShadow: "0 2px 10px rgba(0,0,0,0.35)", border: `1px solid ${C.line}` }}>
            <h3 className="text-sm font-bold mb-3" style={{ color: C.paper }}>Doadores por grupo sanguíneo</h3>
            <div style={{ width: "100%", height: 220 }}>
              <ResponsiveContainer>
                <BarChart data={bloodTypeData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.line} />
                  <XAxis dataKey="tipo" tick={{ fill: C.muted, fontSize: 12 }} axisLine={{ stroke: C.line }} />
                  <YAxis allowDecimals={false} tick={{ fill: C.muted, fontSize: 12 }} axisLine={{ stroke: C.line }} />
                  <Tooltip contentStyle={{ background: C.surfaceRaised, border: `1px solid ${C.line}`, borderRadius: 8, color: C.paper }} />
                  <Bar dataKey="doadores" fill={C.garnet} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl p-4" style={{ background: C.surface, boxShadow: "0 2px 10px rgba(0,0,0,0.35)", border: `1px solid ${C.line}` }}>
            <h3 className="text-sm font-bold mb-3" style={{ color: C.paper }}>Doadores por província</h3>
            {provinceData.length === 0 ? (
              <p className="text-xs" style={{ color: C.muted }}>Ainda sem dados suficientes.</p>
            ) : (
              <div style={{ width: "100%", height: 220 }}>
                <ResponsiveContainer>
                  <BarChart data={provinceData} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.line} />
                    <XAxis type="number" allowDecimals={false} tick={{ fill: C.muted, fontSize: 12 }} axisLine={{ stroke: C.line }} />
                    <YAxis dataKey="provincia" type="category" tick={{ fill: C.muted, fontSize: 11 }} axisLine={{ stroke: C.line }} width={90} />
                    <Tooltip contentStyle={{ background: C.surfaceRaised, border: `1px solid ${C.line}`, borderRadius: 8, color: C.paper }} />
                    <Bar dataKey="doadores" fill={C.gold} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      ) : list.length === 0 ? (
        <p className="text-sm py-10 text-center" style={{ color: C.muted }}>Nada para mostrar aqui.</p>
      ) : (
        <div className="space-y-2">
          {list.map((item) => (
            <div key={item.id} className="rounded-lg p-3 flex items-center justify-between gap-3 flex-wrap" style={{ background: C.surface, boxShadow: "0 2px 10px rgba(0,0,0,0.35)", border: `1px solid ${C.line}` }}>
              <div className="min-w-0">
                {tab === "doadores" ? (
                  <>
                    <div className="text-sm font-semibold truncate">
                      {item.name} <span style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>· {item.bloodType}</span>
                    </div>
                    <div className="text-xs" style={{ color: C.muted }}>
                      {item.diaspora ? "Diáspora" : `${item.city}, ${item.province}`}
                      {" · "}telefone protegido (use "Procurar" para revelar)
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-semibold truncate flex items-center gap-1.5 flex-wrap">
                      {item.place} <span style={{ color: C.faint, fontFamily: "'JetBrains Mono', monospace" }}>· {item.bloodType}</span>
                      {!item.approved && <Badge tone="gold">Por aprovar</Badge>}
                      {verifiedRequesters?.[item.requesterUserId] && <Badge tone="green">Verificado</Badge>}
                    </div>
                    <div className="text-xs mb-1.5" style={{ color: C.muted }}>
                      {item.city}, {item.province} · {item.status} · {item.contactPhone}
                      {item.reportCount > 0 ? ` · ${item.reportCount} sinalizações` : ""}
                    </div>
                    {!verifiedRequesters?.[item.requesterUserId] && (
                      <div className="flex items-center gap-1.5">
                        <input
                          value={institutionInput[item.id] || ""}
                          onChange={(e) => setInstitutionInput((s) => ({ ...s, [item.id]: e.target.value }))}
                          placeholder="Nome da instituição"
                          className="px-2 py-1 rounded text-xs"
                          style={{ ...inputStyle, width: 160 }}
                        />
                        <button
                          onClick={() => onAddVerifiedRequester(item.requesterUserId, institutionInput[item.id] || item.place)}
                          className="text-xs font-semibold"
                          style={{ color: C.green }}
                        >
                          Marcar verificado
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {tab === "pedidos" && !item.approved && (
                  <Btn variant="gold" onClick={() => onApproveRequest(item.id)}>Aprovar</Btn>
                )}
                {confirmId === item.id ? (
                  <>
                    <Btn variant="primary" onClick={() => { (tab === "doadores" ? onDeleteDonor : onDeleteRequest)(item.id); setConfirmId(null); }}>
                      Confirmar
                    </Btn>
                    <button onClick={() => setConfirmId(null)} aria-label="Cancelar" style={{ color: C.faint }}><X size={16} /></button>
                  </>
                ) : (
                  <button onClick={() => setConfirmId(item.id)} className="p-2 px-3 rounded-lg text-xs font-semibold" style={{ color: C.garnet, border: `1px solid ${C.line}` }}>
                    Apagar
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- LEGAL ---------- */
function Legal({ page, onNavigate }) {
  const Section = ({ title, children }) => (
    <div className="mb-6">
      <h3 className="text-base font-bold mb-2" style={{ color: C.paper, fontFamily: "'Bricolage Grotesque', sans-serif" }}>{title}</h3>
      <div className="text-sm leading-relaxed" style={{ color: C.muted }}>{children}</div>
    </div>
  );

  return (
    <div className="fadeUp max-w-2xl mx-auto">
      <div className="flex gap-2 mb-6 flex-wrap">
        <button
          onClick={() => onNavigate("sobre")}
          className="px-3 py-1.5 rounded-full text-sm font-medium"
          style={{ background: page === "sobre" ? C.garnetSoft : "transparent", color: page === "sobre" ? C.garnet : C.muted }}
        >
          Sobre
        </button>
        <button
          onClick={() => onNavigate("privacidade")}
          className="px-3 py-1.5 rounded-full text-sm font-medium"
          style={{ background: page === "privacidade" ? C.garnetSoft : "transparent", color: page === "privacidade" ? C.garnet : C.muted }}
        >
          Privacidade
        </button>
        <button
          onClick={() => onNavigate("termos")}
          className="px-3 py-1.5 rounded-full text-sm font-medium"
          style={{ background: page === "termos" ? C.garnetSoft : "transparent", color: page === "termos" ? C.garnet : C.muted }}
        >
          Termos de Utilização
        </button>
      </div>

      {page === "sobre" && (
        <>
          <h2 className="text-2xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Sobre a Mainga</h2>
          <p className="text-xs mb-6" style={{ color: C.faint }}>A história por trás do projecto</p>

          <Section title="Porque existe a Mainga">
            <p className="mb-2">
              A Mainga nasceu por causa de uma menina muito próxima de nós, que perdeu a vida por falta de
              um doador de sangue a tempo. Não faltou tratamento, nem esperança, nem amor. Faltou sangue, e
              faltou quem soubesse que ele era preciso.
            </p>
            <p className="mb-2">
              Quando a família precisou, a única forma de pedir ajuda foi publicar no estado do WhatsApp e
              esperar que alguém visse, partilhasse e chegasse a tempo.
            </p>
            <p>
              Foi por ela que criámos esta aplicação, para ajudar as famílias. Encontrar um doador não devia
              depender de sorte, nem de quantos seguidores alguém tem. Devia ser tão simples como abrir uma
              aplicação e ver quem pode ajudar. A Mainga existe para ser essa ponte.
            </p>
          </Section>

          <Section title="O nosso compromisso">
            <p>
              Nós não lucramos com sangue. Não cobramos aos doadores nem às famílias, e não vendemos sangue
              nem contactos.
            </p>
          </Section>

          <Section title="Missão">
            <p>
              Ligar, de forma rápida e directa, quem precisa urgentemente de sangue a doadores voluntários
              em Angola. Sem depender de correntes de WhatsApp, sem precisar de conhecer alguém famoso, e
              sem custos para ninguém.
            </p>
          </Section>

          <Section title="Visão">
            <p className="mb-2">
              Uma Angola onde nenhuma família perde alguém que ama só porque não conseguiu encontrar um
              doador compatível a tempo. Onde a distância entre "preciso de ajuda" e "encontrei quem me
              ajude" se mede em minutos, não em dias.
            </p>
            <p>
              A Mainga é um projecto comunitário, feito por quem viu esta dor de perto e decidiu que
              ela não devia repetir-se para mais ninguém.
            </p>
          </Section>
        </>
      )}

      {page === "privacidade" ? (
        <>
          <h2 className="text-2xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Política de Privacidade</h2>
          <p className="text-xs mb-6" style={{ color: C.faint }}>Última actualização: Julho de 2026</p>

          <Section title="O que recolhemos">
            <p className="mb-2">Ao registar-se como doador: nome, telefone, grupo sanguíneo, WhatsApp (sim/não), província e cidade, e opcionalmente a data da última doação.</p>
            <p className="mb-2">Ao publicar um pedido: nome do local, grupo sanguíneo necessário, província, cidade, número de unidades, urgência, telefone de contacto e notas opcionais.</p>
            <p>Para entrar na plataforma: o seu endereço de email.</p>
          </Section>

          <Section title="Como usamos os seus dados">
            <p className="mb-2">Os dados servem exclusivamente para ligar quem precisa de sangue a quem pode doar: mostrar pedidos urgentes a doadores compatíveis, e permitir contacto directo entre as partes.</p>
            <p>Não vendemos nem partilhamos os seus dados com terceiros para fins publicitários. Não existe qualquer modelo de negócio por trás da Mainga. É um projecto comunitário.</p>
          </Section>

          <Section title="Quem vê o quê">
            <p className="mb-2">O grupo sanguíneo, disponibilidade, província e cidade de um doador são visíveis a qualquer pessoa autenticada na plataforma, para permitir a correspondência com pedidos.</p>
            <p>O seu telefone só é revelado a outra pessoa quando ela clica explicitamente em "Revelar contacto". Essa acção fica registada (data e quem revelou) para prevenir abuso, com um limite diário de revelações por conta.</p>
            <p>Se indicar uma instituição parceira no seu registo, essa instituição poderá ver o seu nome, grupo sanguíneo, localização e data da última doação, para acompanhar os seus doadores. Pode apagar o seu registo a qualquer momento.</p>
          </Section>

          <Section title="Onde ficam guardados os dados">
            <p>Os dados são guardados numa base de dados gerida pela Supabase (infra-estrutura na União Europeia). Não guardamos os dados em servidores próprios.</p>
          </Section>

          <Section title="Os seus direitos">
            <p className="mb-2">Pode apagar o seu registo de doador a qualquer momento, directamente na página "Ser doador".</p>
            <p>Para apagar a sua conta por completo, ou pedir uma cópia dos seus dados, contacte-nos através do email indicado no rodapé.</p>
          </Section>

          <Section title="Menores de idade">
            <p>A doação de sangue em Angola exige idade mínima legal. A Mainga não se destina a ser usada por menores para se registarem como doadores.</p>
          </Section>

          <Section title="Contacto">
            <p>Dúvidas sobre esta política podem ser enviadas para o email de contacto indicado no rodapé da plataforma.</p>
          </Section>
        </>
      ) : (
        <>
          <h2 className="text-2xl font-extrabold mb-1" style={{ fontFamily: "'Bricolage Grotesque', sans-serif" }}>Termos de Utilização</h2>
          <p className="text-xs mb-6" style={{ color: C.faint }}>Última actualização: Julho de 2026</p>

          <Section title="O que é a Mainga">
            <p>A Mainga é uma plataforma comunitária que liga pessoas que precisam de sangue a doadores voluntários em Angola. Não somos um hospital, banco de sangue, nem prestador de cuidados de saúde.</p>
          </Section>

          <Section title="O que a Mainga não faz">
            <p className="mb-2">Não realizamos colheitas de sangue, não verificamos a compatibilidade médica entre doador e receptor, e não garantimos a veracidade de cada pedido publicado. Existem, no entanto, mecanismos de aprovação por administradores e sinalização pela comunidade para reduzir abusos.</p>
            <p>Toda a doação efectiva de sangue deve ocorrer num hospital ou banco de sangue autorizado, seguindo os protocolos médicos apropriados.</p>
          </Section>

          <Section title="Responsabilidades do utilizador">
            <p className="mb-2">Ao usar a Mainga, compromete-se a fornecer informação verdadeira, não publicar pedidos falsos ou enganosos, e não usar os contactos obtidos na plataforma para fins diferentes de coordenar uma doação de sangue.</p>
            <p>Contas usadas para publicar pedidos falsos, assediar outros utilizadores, ou tentar contornar os limites de segurança da plataforma podem ser suspensas sem aviso prévio.</p>
          </Section>

          <Section title="Limitação de responsabilidade">
            <p>A Mainga é fornecida "tal como está", sem garantias de disponibilidade contínua. Não nos responsabilizamos por danos resultantes do uso da plataforma, incluindo (mas não limitado a) informação incorrecta fornecida por utilizadores, ou falhas de comunicação entre doador e receptor.</p>
          </Section>

          <Section title="Alterações a estes termos">
            <p>Podemos actualizar estes termos à medida que a plataforma evolui. Alterações significativas serão reflectidas na data no topo desta página.</p>
          </Section>

          <Section title="Contacto">
            <p>Para questões sobre estes termos, use o email de contacto indicado no rodapé.</p>
          </Section>
        </>
      )}
    </div>
  );
}

/* ---------- REDE DE SEGURANÇA CONTRA FALHAS ---------- */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error("Muxima/Mainga crash:", error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div
          className="w-full min-h-screen flex flex-col items-center justify-center px-6 text-center"
          style={{ background: C.bg, color: C.paper, fontFamily: "'Inter', sans-serif" }}
        >
          <span className="text-xl font-extrabold mb-3" style={{ fontFamily: "'Bricolage Grotesque', sans-serif", color: C.garnet }}>
            Mainga
          </span>
          <ShieldAlert size={32} color={C.gold} className="mb-4" />
          <h1 className="text-lg font-bold mb-2">Algo correu mal.</h1>
          <p className="text-sm max-w-sm mb-6" style={{ color: C.muted }}>
            Não é o fim do mundo. Só um problema técnico inesperado. Recarregue a página; se um pedido
            era mesmo urgente, ligue directamente ao contacto partilhado, sem esperar pela app.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-lg font-semibold text-sm"
            style={{ background: C.garnet, color: "#fff" }}
          >
            Recarregar página
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function Mainga() {
  return (
    <ErrorBoundary>
      <MaingaApp />
    </ErrorBoundary>
  );
}
