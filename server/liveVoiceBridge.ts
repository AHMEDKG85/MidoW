import crypto from 'node:crypto';
import type http from 'node:http';
import {
  ActivityHandling,
  Behavior,
  EndSensitivity,
  type FunctionDeclaration,
  InteractionStatus,
  type LiveServerMessage,
  Modality,
  type Session,
  StartSensitivity,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import {
  type AllowedLiveVoice,
  getV1BetaAiClient,
  LIVE_VOICE_GEMINI_MODEL,
  recordAiEvent,
  resolveGeminiApiKey,
  resolveVoiceName,
  searchEyewearImagesWithPexels,
  searchWebWithTavily,
} from './aiProviders.js';
import { hasDisallowedTranscriptScript } from './assistantService.js';

interface LiveVoiceTicketRecord {
  ticket: string;
  rateKey: string;
  voiceName: AllowedLiveVoice;
  language: 'ar' | 'en';
  allowWebSearch: boolean;
  contextSnapshot: string;
  historySummary: string;
  expiresAtMs: number;
}

const liveTickets = new Map<string, LiveVoiceTicketRecord>();

export function issueLiveVoiceTicket(params: {
  rateKey: string;
  voiceName?: unknown;
  language?: unknown;
  allowWebSearch?: boolean;
  contextSnapshot?: string;
  historySummary?: string;
}): { ticket: string; expiresInSec: number; voiceName: AllowedLiveVoice } {
  const now = Date.now();
  for (const [k, v] of liveTickets) {
    if (v.expiresAtMs <= now) liveTickets.delete(k);
  }
  const ticket = crypto.randomBytes(24).toString('base64url');
  const voiceName = resolveVoiceName(params.voiceName);
  const language: 'ar' | 'en' = params.language === 'en' ? 'en' : 'ar';
  liveTickets.set(ticket, {
    ticket,
    rateKey: params.rateKey || 'admin',
    voiceName,
    language,
    allowWebSearch: params.allowWebSearch !== false,
    contextSnapshot: String(params.contextSnapshot || '').slice(0, 18_000),
    historySummary: String(params.historySummary || '').slice(0, 2400),
    expiresAtMs: now + 90_000,
  });
  return { ticket, expiresInSec: 90, voiceName };
}

export function consumeLiveVoiceTicket(ticket: string): LiveVoiceTicketRecord | null {
  const clean = String(ticket || '').trim();
  if (!clean) return null;
  const entry = liveTickets.get(clean);
  if (!entry) return null;
  liveTickets.delete(clean);
  if (entry.expiresAtMs <= Date.now()) return null;
  return entry;
}

function buildLiveTools(allowWebSearch: boolean): Array<{ functionDeclarations: FunctionDeclaration[] }> {
  const declarations: FunctionDeclaration[] = [
    {
      name: 'mido_navigate',
      description:
        'Navigate inside Mido Optics app pages without full reload. Pages: customers, orders, inventory, lens-inventory, reviews, repairs, repair-orders, archive, prices, stats, settings, sync-status.',
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties: {
          page: { type: Type.STRING, description: 'Target page route ID.' },
        },
        required: ['page'],
      },
    },
    {
      name: 'mido_query_app_data',
      description:
        'Read live shop data: search customers, last added customer, customer history, undelivered orders, search repairs, search prices, list branches, missing lens orders, search frames/inventory, low stock, top sellers, stock movements, lens availability (Positive/Negative/Mix/SPH/CYL/B.N./PH.G), today invoices, lookup invoice, monthly sales, or open BI report.',
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties: {
          operation: {
            type: Type.STRING,
            description:
              'search_customers | get_last_customer | get_customer_history | list_undelivered_customers | search_repairs | search_prices | list_branches | get_missing_lenses | search_inventory | get_low_stock_items | get_top_selling_products | get_inventory_movements | search_lenses | get_today_invoices | lookup_invoice | get_monthly_sales_summary | show_bi_report',
          },
          query: { type: Type.STRING, description: 'Search text, customer name, frame name, repair, price item, invoice/tracking code, or lens power like -1.25 / +2.00 / Mix / B.N. / PH.G.' },
          sph: { type: Type.STRING },
          cyl: { type: Type.STRING },
          polarity: { type: Type.STRING, description: 'plus | minus | mix | any' },
          recordId: { type: Type.STRING },
        },
        required: ['operation'],
      },
    },
    {
      name: 'mido_open_record',
      description:
        'Open modals/records or execute safe instant UI commands: add customer, add repair, QR deliver, quick search, shortcuts guide, order modal, invoice modal, customer profile, WhatsApp dispatch, switch inventory branch, toggle theme, or trigger cloud sync.',
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            description:
              'open_order | open_invoice | open_customer_profile | open_whatsapp | open_add_customer | open_add_repair | open_qr_deliver | open_quick_search | open_shortcuts_guide | switch_inventory_branch | toggle_theme | trigger_cloud_sync',
          },
          recordId: { type: Type.STRING },
          customerName: { type: Type.STRING },
          branchId: { type: Type.STRING },
          branchName: { type: Type.STRING },
          theme: { type: Type.STRING, description: 'light | dark | toggle' },
        },
        required: ['action'],
      },
    },
    {
      name: 'mido_propose_confirmed_action',
      description:
        'Prepare a confirmation card for ANY mutation/edit/restore/delete across the entire app (customers, repairs, prices, frames inventory, branches, categories, lens inventory, settings). NEVER executes silently; displays summary to user for explicit approval.',
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties: {
          actionType: {
            type: Type.STRING,
            description:
              'create_customer | update_customer | update_customer_phone | delete_customer | restore_customer_order | create_inventory_product | update_inventory_product | adjust_inventory_stock | delete_inventory_product | add_inventory_branch | delete_inventory_branch | add_inventory_category | adjust_lens_stock | create_repair | update_repair | delete_repair | restore_repair_order | add_price_item | update_price_item | delete_price_item | update_settings | advance_stage | deliver_customer | advance_repair_stage | deliver_repair',
          },
          summaryLabel: { type: Type.STRING },
          recordId: { type: Type.STRING },
          name: { type: Type.STRING },
          phone: { type: Type.STRING },
          frame: { type: Type.STRING },
          brand: { type: Type.STRING },
          sku: { type: Type.STRING },
          colorName: { type: Type.STRING },
          size: { type: Type.STRING },
          qty: { type: Type.NUMBER },
          delta: { type: Type.NUMBER },
          lowStockThreshold: { type: Type.NUMBER },
          category: { type: Type.STRING },
          categoryId: { type: Type.STRING },
          categoryName: { type: Type.STRING },
          branchId: { type: Type.STRING },
          branchName: { type: Type.STRING },
          branchCode: { type: Type.STRING },
          modelId: { type: Type.STRING },
          variantId: { type: Type.STRING },
          deleteTarget: { type: Type.STRING },
          sheetId: { type: Type.STRING },
          sheetName: { type: Type.STRING },
          sph: { type: Type.STRING },
          cyl: { type: Type.STRING },
          framePrice: { type: Type.NUMBER },
          lens: { type: Type.STRING },
          lensPrice: { type: Type.NUMBER },
          total: { type: Type.NUMBER },
          paid: { type: Type.NUMBER },
          glassesType: { type: Type.STRING },
          weldingType: { type: Type.STRING },
          pickupDate: { type: Type.STRING },
          shopName: { type: Type.STRING },
          address: { type: Type.STRING },
          publicBaseUrl: { type: Type.STRING },
          autoWhatsApp: { type: Type.BOOLEAN },
          uiLanguage: { type: Type.STRING },
          notes: { type: Type.STRING },
          nextStage: { type: Type.NUMBER },
        },
        required: ['actionType', 'summaryLabel'],
      },
    },
    {
      name: 'mido_search_images',
      description: 'Search real licensed eyewear photos via Pexels gallery (Ray-Ban, aviator, sunglasses, optical frames).',
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING },
        },
        required: ['query'],
      },
    },
  ];

  if (allowWebSearch) {
    declarations.push({
      name: 'mido_web_search',
      description:
        'Search the live web (via Tavily) for eyewear prices, optical brands, market trends, fashion analysis, or product specs.',
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: { type: Type.STRING },
        },
        required: ['query'],
      },
    });
  }

  return [{ functionDeclarations: declarations }];
}

function buildLiveSystemInstruction(ticket: LiveVoiceTicketRecord): string {
  const langRule =
    ticket.language === 'en'
      ? 'STRICT LANGUAGE RULE: Understand and recognize ONLY English and Arabic (Egyptian or Modern Standard). Respond in clear natural English only (you may understand Arabic input). NEVER transcribe, interpret, translate, or respond in Hindi, Devanagari, Urdu, Persian, French, Spanish, German, Turkish, Chinese, Japanese, Korean, Russian, or any language other than English and Arabic. If the speaker uses another language, politely ask in English to speak in English or Arabic only.'
      : 'STRICT LANGUAGE RULE: Understand and recognize ONLY Arabic (Egyptian or Modern Standard) and English. Respond in clear natural Arabic only (you may understand English input and optical terms). NEVER transcribe, interpret, translate, or respond in Hindi, Devanagari, Urdu, Persian, French, Spanish, German, Turkish, Chinese, Japanese, Korean, Russian, or any language other than Arabic and English. If the speaker uses another language, politely ask in Arabic to speak in Arabic or English only.';

  return [
    'You are Mido AI, the real-time voice business partner built inside Mido Optics.',
    langRule,
    'Keep spoken answers concise, warm, direct, and easy to interrupt.',
    'Currency is EGP / ج.م.',
    'Use tools to actually inspect Mido data or navigate pages instead of guessing.',
    'IMPORTANT SAFETY RULE: Never mutate customers, phones, inventory products, repairs, or financial/delivery approvals without calling mido_propose_confirmed_action so the user confirms on screen first.',
    'Never invent customer names, stock counts, prices, lens powers, or external links.',
    ticket.historySummary ? `<RECENT THREAD MEMORY>\n${ticket.historySummary}\n</RECENT THREAD MEMORY>` : '',
    ticket.contextSnapshot ? `<SHOP DATA>\n${ticket.contextSnapshot}\n</SHOP DATA>` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function attachLiveVoiceWebSocket(httpServer: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const host = request.headers.host || 'localhost';
      const parsed = new URL(request.url || '/', `http://${host}`);
      if (parsed.pathname !== '/api/assistant/live') {
        return;
      }
      const ticketId = parsed.searchParams.get('ticket') || '';
      const ticket = consumeLiveVoiceTicket(ticketId);
      if (!ticket) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (clientWs) => {
        wss.emit('connection', clientWs, request, ticket);
      });
    } catch {
      try {
        socket.destroy();
      } catch {
        // ignore
      }
    }
  });

  wss.on('connection', async (clientWs: WebSocket, _req: http.IncomingMessage, ticket: LiveVoiceTicketRecord) => {
    const apiKey = resolveGeminiApiKey();
    if (!apiKey) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          error: 'خدمة Gemini Live غير مفعّلة على الخادم حالياً (GEMINI_API_KEY).',
        }),
      );
      clientWs.close(1011, 'Gemini key not configured');
      return;
    }

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // ignore closed socket race
        }
      }
    };

    const liveAi = getV1BetaAiClient(apiKey);
    let session: Session | null = null;
    let closed = false;
    let isAlive = true;
    const pendingClientToolTimeouts = new Map<string, ReturnType<typeof setTimeout>>();

    const heartbeatTimer = setInterval(() => {
      if (closed || clientWs.readyState !== WebSocket.OPEN) return;
      if (!isAlive) {
        try {
          clientWs.terminate();
        } catch {
          // ignore
        }
        return;
      }
      isAlive = false;
      try {
        clientWs.ping();
      } catch {
        // ignore closed race
      }
    }, 25_000);

    clientWs.on('pong', () => {
      isAlive = true;
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeatTimer);
      for (const t of pendingClientToolTimeouts.values()) clearTimeout(t);
      pendingClientToolTimeouts.clear();
      try {
        session?.close();
      } catch {
        // ignore
      }
      session = null;
    };

    try {
      sendToClient({ type: 'status', state: 'connecting', model: LIVE_VOICE_GEMINI_MODEL });
      session = await liveAi.live.connect({
        model: LIVE_VOICE_GEMINI_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: ticket.voiceName,
              },
            },
          },
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MINIMAL,
          },
          realtimeInputConfig: {
            activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
            automaticActivityDetection: {
              disabled: false,
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
              prefixPaddingMs: 200,
              silenceDurationMs: 800,
            },
          },
          inputAudioTranscription: {
            languageCodes: ticket.language === 'en' ? ['en-US', 'ar-EG'] : ['ar-EG', 'en-US'],
          },
          outputAudioTranscription: {
            languageCodes: ticket.language === 'en' ? ['en-US', 'ar-EG'] : ['ar-EG', 'en-US'],
          },
          tools: buildLiveTools(ticket.allowWebSearch),
          systemInstruction: buildLiveSystemInstruction(ticket),
        },
        callbacks: {
          onopen: () => {
            sendToClient({
              type: 'ready',
              model: LIVE_VOICE_GEMINI_MODEL,
              voiceName: ticket.voiceName,
            });
          },
          onmessage: async (message: LiveServerMessage) => {
            if (closed) return;

            const serverContent = message.serverContent;
            if (serverContent?.interrupted) {
              sendToClient({ type: 'interrupted' });
            }

            if (serverContent?.inputTranscription?.text) {
              const rawInputText = serverContent.inputTranscription.text;
              if (!hasDisallowedTranscriptScript(rawInputText)) {
                sendToClient({
                  type: 'input_transcript',
                  text: rawInputText,
                  finished: Boolean(serverContent.inputTranscription.finished),
                });
              }
            }

            if (serverContent?.outputTranscription?.text) {
              const rawOutputText = serverContent.outputTranscription.text;
              if (!hasDisallowedTranscriptScript(rawOutputText)) {
                sendToClient({
                  type: 'output_transcript',
                  text: rawOutputText,
                  finished: Boolean(serverContent.outputTranscription.finished),
                });
              }
            }

            for (const part of serverContent?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendToClient({
                  type: 'audio',
                  data: part.inlineData.data,
                  mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                });
              }
            }

            if (message.goAway) {
              sendToClient({
                type: 'go_away',
                timeLeft: message.goAway.timeLeft || '',
              });
            }

            const status = serverContent?.interactionStatus;
            if (status === InteractionStatus.IN_PROGRESS) {
              sendToClient({ type: 'interaction_status', status: 'in_progress' });
            } else if (status === InteractionStatus.IDLE) {
              sendToClient({ type: 'interaction_status', status: 'idle' });
            }
            if (serverContent?.turnComplete) {
              sendToClient({ type: 'turn_complete' });
            }

            for (const call of message.toolCall?.functionCalls ?? []) {
              const callId = call.id || `call_${Date.now().toString(36)}`;
              const callName = call.name || '';
              const args = (call.args && typeof call.args === 'object' ? call.args : {}) as Record<
                string,
                unknown
              >;

              if (callName === 'mido_web_search') {
                const searchRes = await searchWebWithTavily({
                  query: String(args.query || ''),
                  maxResults: 5,
                });
                if (searchRes.results.length > 0) {
                  sendToClient({
                    type: 'tool_side_effect',
                    kind: 'web_search',
                    data: searchRes,
                  });
                }
                session?.sendToolResponse({
                  functionResponses: [
                    {
                      id: callId,
                      name: callName,
                      response: searchRes.ok
                        ? {
                            ok: true,
                            answer: searchRes.answer || '',
                            results: searchRes.results.map((r) => ({
                              title: r.title,
                              url: r.url,
                              site: r.siteName,
                              snippet: r.snippet,
                              date: r.publishedDate || '',
                            })),
                          }
                        : {
                            ok: false,
                            notice: searchRes.notice || searchRes.error || 'Search unavailable',
                          },
                    },
                  ],
                });
                continue;
              }

              if (callName === 'mido_search_images') {
                const imgRes = await searchEyewearImagesWithPexels({
                  query: String(args.query || ''),
                  perPage: 6,
                });
                if (imgRes.images.length > 0) {
                  sendToClient({
                    type: 'tool_side_effect',
                    kind: 'images',
                    data: imgRes,
                  });
                }
                session?.sendToolResponse({
                  functionResponses: [
                    {
                      id: callId,
                      name: callName,
                      response: imgRes.ok
                        ? {
                            ok: true,
                            count: imgRes.images.length,
                            images: imgRes.images.map((img) => ({
                              title: img.title,
                              photographer: img.photographer,
                              sourceUrl: img.sourceUrl,
                            })),
                          }
                        : {
                            ok: false,
                            notice: imgRes.notice || imgRes.error || 'Image search unavailable',
                          },
                    },
                  ],
                });
                continue;
              }

              // Forward Mido in-app tools to connected browser client and await response (max 7s)
              sendToClient({
                type: 'client_tool_call',
                id: callId,
                name: callName,
                args,
              });

              const timeoutId = setTimeout(() => {
                pendingClientToolTimeouts.delete(callId);
                try {
                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: callId,
                        name: callName,
                        response: {
                          ok: false,
                          error: 'Client tool execution timed out.',
                        },
                      },
                    ],
                  });
                } catch {
                  // ignore
                }
              }, 7000);
              pendingClientToolTimeouts.set(callId, timeoutId);
            }
          },
          onerror: (err: unknown) => {
            const msg = err instanceof Error ? err.message : 'Live session error';
            recordAiEvent('error', 'live', `Gemini Live error: ${msg}`);
            sendToClient({ type: 'error', error: 'حدث خطأ مؤقت في جلسة الصوت المباشر، جارٍ محاولة إعادة التوصيل.' });
          },
          onclose: () => {
            sendToClient({ type: 'closed' });
            cleanup();
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.close(1000, 'Gemini live closed');
            }
          },
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      recordAiEvent('error', 'live', `Failed to open Gemini Live session: ${msg}`);
      sendToClient({
        type: 'error',
        error: 'تعذر فتح جلسة الصوت المباشر حالياً، تأكد من الاتصال وصلاحية الخدمة.',
      });
      cleanup();
      clientWs.close(1011, 'Live connection failed');
      return;
    }

    clientWs.on('message', (raw) => {
      if (closed || !session) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
          context?: string;
          id?: string;
          name?: string;
          result?: Record<string, unknown>;
        };

        if (msg.type === 'audio' && typeof msg.audio === 'string' && msg.audio) {
          session.sendRealtimeInput({
            audio: {
              data: msg.audio,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          session.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text.trim().slice(0, 2000) }] }],
            turnComplete: true,
          });
        } else if (msg.type === 'context' && typeof msg.context === 'string') {
          session.sendContextUpdate({
            systemInstruction: buildLiveSystemInstruction({
              ...ticket,
              contextSnapshot: msg.context.slice(0, 18_000),
            }),
          });
        } else if (msg.type === 'client_tool_result' && typeof msg.id === 'string') {
          const t = pendingClientToolTimeouts.get(msg.id);
          if (t) {
            clearTimeout(t);
            pendingClientToolTimeouts.delete(msg.id);
          }
          session.sendToolResponse({
            functionResponses: [
              {
                id: msg.id,
                name: String(msg.name || 'mido_query_app_data'),
                response:
                  msg.result && typeof msg.result === 'object'
                    ? msg.result
                    : { ok: true },
              },
            ],
          });
        } else if (msg.type === 'end_audio') {
          session.sendRealtimeInput({ audioStreamEnd: true });
        } else if (msg.type === 'interrupt') {
          // Client triggered barge-in manually or via local VAD; notify client so turn state resets immediately.
          sendToClient({ type: 'interrupted' });
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        if (/closed|not open|disconnected|websocket/i.test(errMsg)) {
          recordAiEvent('warn', 'live', `Gemini Live send failed on closed session: ${errMsg}`);
          sendToClient({ type: 'closed' });
          cleanup();
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.close(1012, 'Gemini session closed');
          }
        }
      }
    });

    clientWs.on('close', () => {
      cleanup();
    });

    clientWs.on('error', () => {
      cleanup();
    });
  });

  return wss;
}
