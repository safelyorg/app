// Safely extension language: English or Portuguese (Brazil).
//
// How the language is chosen:
// 1. The person's own choice (the EN / PT button in the panel header),
//    saved in chrome.storage.local as "safely_lang".
// 2. Otherwise the Chrome language: Portuguese Chrome -> Portuguese.
// 3. Otherwise English.
//
// The English text itself is the key: t("Sign in free") returns
// "Entrar grátis" in Portuguese and "Sign in free" in English. A text
// that is not in the list below simply stays in English, so nothing
// ever shows blank.
//
// Every other script reads this through window.__safelyI18n and falls
// back to plain English when it is missing (the tests load files one
// at a time, without this one).
//
// The result text written by Safely (the reasons under each check and
// the risk factor explanations) is translated by the backend: the
// extension sends "language" with every scan, and when the language is
// changed on a result already showing, panel.ts asks the backend for
// that scan's saved translation (the same one the dashboard shows).
//
// These words are the same as the dashboard's
// (dashboard/locales/pt-br.json) - change both together.
//
// To add a language: add its code to LANGS, add its word list next to
// PT, and add it to backend/services/translation.rs.

(function () {
  "use strict";

  type Lang = "en" | "pt-br";

  const STORAGE_KEY = "safely_lang";
  const LANGS: Lang[] = ["en", "pt-br"];

  const PT: Record<string, string> = {
    // ---------- panel ----------
    "Safely doesn't check this page — open a listing on a supported marketplace to scan it.":
      "O Safely não verifica esta página — abra um anúncio em um marketplace compatível para analisá-lo.",
    "Sign in free to analyze this listing. You get 5 free scans every month — no credit card needed.":
      "Entre grátis para analisar este anúncio. Você tem 5 verificações grátis por mês — sem cartão de crédito.",
    "Sign in free": "Entrar grátis",
    Reload: "Recarregar",
    "You've used all your scans for this month.": "Você usou todas as suas verificações deste mês.",
    "See plans": "Ver planos",
    "Not a listing page": "Não é uma página de anúncio",
    "Sign in required": "É preciso entrar",
    "Scan limit reached": "Limite de verificações atingido",
    "Couldn't analyze this listing": "Não foi possível analisar este anúncio",
    "You've checked several listings quickly. Try again in {time}.":
      "Você verificou vários anúncios em pouco tempo. Tente novamente em {time}.",
    "You can check another listing now.": "Você já pode verificar outro anúncio.",
    "Couldn't analyze this listing right now. Please try again in a moment.":
      "Não foi possível analisar este anúncio agora. Tente novamente em instantes.",
    "Change language": "Mudar idioma",
    Risk: "Risco",
    Intelligence: "Inteligência",

    Details: "Detalhes",
    Close: "Fechar",
    "Show {n} more": "Mostrar mais {n}",
    "Show less": "Mostrar menos",
    "Open a supplier listing": "Abra o anúncio de um fornecedor",
    "Sign in to check suppliers": "Entre para verificar fornecedores",
    "This check didn't finish": "Esta verificação não terminou",
    "You've used this month's scans": "Você usou as verificações deste mês",

    // ---------- waiting screen ----------
    "Checking this supplier": "Verificando este fornecedor",
    "Result ready": "Resultado pronto",
    "Checking this supplier. Usually a few seconds.":
      "Verificando este fornecedor. Costuma levar alguns segundos.",
    "Reading the listing": "Lendo o anúncio",
    // ---------- "Check this website" ----------
    "This isn't a marketplace listing. Safely can check this shop's own website instead: how old it is, the company behind it, its policies and how you can pay. It counts as one scan.":
      "Isto não é um anúncio de marketplace. O Safely pode verificar o próprio site desta loja: há quanto tempo existe, a empresa por trás dele, as políticas e como você pode pagar. Conta como uma verificação.",
    "Check this website": "Verificar este site",
    "Is this shop safe?": "Esta loja é segura?",
    "Checking this website. Usually 10 to 20 seconds.":
      "Verificando este site. Normalmente leva de 10 a 20 segundos.",
    "Reading the shop's pages": "Lendo as páginas da loja",
    "Checking the domain": "Verificando o domínio",
    "Looking for the company behind it": "Procurando a empresa por trás dele",
    "Checking the shop's policies": "Verificando as políticas da loja",
    "Checking payment and prices": "Verificando pagamento e preços",
    "Checking official records": "Verificando registros oficiais",
    "Checking the seller account": "Verificando a conta do vendedor",
    "Looking up the website": "Consultando o site",
    "Searching the web for reports": "Procurando denúncias na internet",
    "Comparing the price": "Comparando o preço",
    "Checking payment terms": "Verificando as condições de pagamento",
    "Working out the score": "Calculando a nota",

    // ---------- plan / scan limit ----------
    "your next monthly reset": "a próxima renovação mensal",
    Unlimited: "Ilimitado",
    "You've used your {limit} free scans for this month. Upgrade to Team or Enterprise to keep scanning now, or your free scans come back on {date}.":
      "Você usou suas {limit} verificações grátis deste mês. Assine o Team ou o Enterprise para continuar agora, ou suas verificações grátis voltam em {date}.",
    "You've used all {limit} scans included in your plan this month.":
      "Você usou todas as {limit} verificações incluídas no seu plano este mês.",
    "You've used all the scans included in your plan this month.":
      "Você usou todas as verificações incluídas no seu plano este mês.",

    // ---------- risk tab ----------
    "Low risk": "Baixo risco",
    Caution: "Risco moderado",
    "High risk": "Alto risco",
    "No major warnings found": "Nenhum alerta importante encontrado",
    "Not enough information": "Informações insuficientes",
    "Check this supplier carefully yourself": "Verifique este fornecedor com cuidado",
    "Before you pay, check:": "Antes de pagar, confira:",
    "Pay through the platform's buyer protection, or only to a bank account in the company's own name":
      "Pague pela proteção ao comprador da plataforma, ou só para uma conta bancária no nome da própria empresa",
    "Confirm the bank details on a video call": "Confirme os dados bancários em uma chamada de vídeo",
    "Don't pay the full amount before delivery": "Não pague o valor total antes da entrega",
    "Review before proceeding": "Revise antes de prosseguir",
    "Don't pay this supplier yet.": "Não pague este fornecedor ainda.",
    "Check these points before you pay.": "Confira estes pontos antes de pagar.",
    "No warning signs found.": "Nenhum sinal de alerta encontrado.",
    "No serious warning signs.": "Nenhum alerta grave.",
    "All {total} checks look fine.": "Todas as {total} verificações parecem boas.",
    "1 of {total} checks needs a look.": "1 de {total} verificações precisa de atenção.",
    "{n} of {total} checks need a look.": "{n} de {total} verificações precisam de atenção.",
    Contact: "Contato",
    "What we found": "O que encontramos",
    // Free plan: the rest of the result is on paid plans ("See plans" is above)
    "See the full report": "Veja o relatório completo",
    "All {total} checks with their reasons, outside records, online presence and the PDF report are on the Team and Enterprise plans.":
      "As {total} verificações com os motivos, os registros externos, a presença online e o relatório em PDF estão nos planos Team e Enterprise.",
    "Details are on the Team and Enterprise plans": "Os detalhes estão nos planos Team e Enterprise",
    "See all {total} checks with their reasons, outside records (registers, sanctions, trade shows, website history), online presence, scam warnings and the \"Before you pay\" checklist.":
      "Veja as {total} verificações com os motivos, os registros externos (registros, sanções, feiras, histórico do site), a presença online, os alertas de golpe e a lista \"Antes de pagar\".",
    Supplier: "Fornecedor",
    "On {platform} for": "No {platform} há",
    "Company age": "Idade da empresa",
    "Reports on Safely": "Denúncias no Safely",
    "Safely visits by month": "Visitas no Safely por mês",
    "I'll go ahead": "Vou seguir em frente",
    "I'll walk away": "Vou desistir",
    "Had a problem with this supplier?": "Teve problema com este fornecedor?",
    "Report it": "Denunciar",
    "You reported this supplier.": "Você denunciou este fornecedor.",
    "You already reported this supplier.": "Você já denunciou este fornecedor.",
    "Checked in {s} seconds": "Verificado em {s} segundos",
    "Report this supplier": "Denunciar este fornecedor",
    "Your report warns other buyers who check this supplier.":
      "Sua denúncia alerta outros compradores que verificarem este fornecedor.",
    "Took payment and never shipped": "Recebeu o pagamento e não enviou",
    "Goods were fake or not as described": "Mercadoria falsa ou diferente do anunciado",
    "Sent the wrong goods": "Enviou a mercadoria errada",
    "Stopped replying after payment": "Parou de responder após o pagamento",
    "Something else looked like a scam": "Outra coisa pareceu golpe",
    "Send report": "Enviar denúncia",
    "Sending…": "Enviando…",
    "Report sent": "Denúncia enviada",
    "Thank you for warning other buyers.": "Obrigado por alertar outros compradores.",
    "Seller Information": "Informações do Vendedor",
    Username: "Usuário",
    Phone: "Telefone",
    "Account age": "Idade da conta",
    Location: "Localização",
    "Last active": "Última atividade",
    Status: "Status",
    "Fraud Reports": "Denúncias de fraude",
    Platform: "Plataforma",
    "Visit activity — 12 months": "Atividade de visitas · 12 meses",
    Jan: "Jan",
    Feb: "Fev",
    Mar: "Mar",
    Apr: "Abr",
    May: "Mai",
    Jun: "Jun",
    Jul: "Jul",
    Aug: "Ago",
    Sep: "Set",
    Oct: "Out",
    Nov: "Nov",
    Dec: "Dez",
    "I'm proceeding": "Vou prosseguir",
    "I'm backing out": "Vou desistir",
    "Thanks - your response has been recorded.": "Obrigado — sua resposta foi registrada.",
    "Could not save your response. Please try again.":
      "Não foi possível salvar sua resposta. Tente novamente.",
    "Please sign in again to save your response.":
      "Entre novamente na sua conta para salvar sua resposta.",
    "No fraud reports found on the Safely network.":
      "Registro limpo na rede Safely. Nenhuma denúncia de fraude encontrada.",
    "1 fraud report found on the Safely network. Proceed with caution.":
      "1 denúncia de fraude encontrada na rede Safely. Prossiga com cautela.",
    "{n} fraud reports found on the Safely network. High-risk seller.":
      "{n} denúncias de fraude encontradas na rede Safely. Vendedor de alto risco.",
    "Report this seller": "Denunciar este vendedor",
    "If you experienced fraud or suspicious behavior from this seller, help protect others by submitting a report.":
      "Se você sofreu fraude ou viu um comportamento suspeito deste vendedor, ajude a proteger outras pessoas enviando uma denúncia.",
    "Select reason": "Escolha o motivo",
    Scam: "Golpe",
    "Seller took payment and disappeared": "O vendedor recebeu o pagamento e sumiu",
    "Fake item": "Produto falso",
    "Item was counterfeit or misrepresented": "O produto era falsificado ou diferente do anunciado",
    "No delivery": "Não entregue",
    "Payment sent but item never arrived": "Pagamento enviado, mas o produto nunca chegou",
    "Wrong item": "Produto errado",
    "Received something different": "Recebi algo diferente",
    "Non responsive": "Sem resposta",
    "Seller stopped responding after payment": "O vendedor parou de responder após o pagamento",
    "Submit Report": "Enviar denúncia",
    "Submitting...": "Enviando...",
    "Report submitted. Thank you for helping protect the community.":
      "Denúncia enviada. Obrigado por ajudar a proteger a comunidade.",
    "Please select a reason before submitting.": "Escolha um motivo antes de enviar.",
    "Please sign in again to submit a report.": "Entre novamente para enviar uma denúncia.",
    "Failed to submit report. Please try again.":
      "Não foi possível enviar a denúncia. Tente novamente.",
    unknown: "Desconhecido",
    reported: "Denunciado",
    verified: "Verificado",

    // ---------- details tab ----------
    "need a look": "precisam de atenção",
    "needs a look": "precisa de atenção",
    "look fine": "parecem boas",
    "looks fine": "parece boa",
    "Needs a look": "Precisa de atenção",
    "Looks fine": "Parece bom",
    "Online presence": "Presença online",
    "Scam warnings online": "Alertas de golpe na internet",
    "Google search": "Pesquisa no Google",
    "Complaint sites": "Sites de reclamação",
    "No scam warnings found for this name": "Nenhum alerta de golpe encontrado para este nome",
    "Read these before you pay. Some may be about something else.": "Leia antes de pagar. Alguns podem ser sobre outra coisa.",
    "1 link": "1 link",
    "{n} links": "{n} links",
    "Not found on {list}": "Não encontrado em {list}",
    "Before you pay": "Antes de pagar",
    "All {n} signals checked. No red flags detected.":
      "Todos os {n} sinais verificados. Nenhum sinal de alerta detectado.",
    "{bad} of {n} signals need your attention.": "{bad} de {n} sinais precisam da sua atenção.",
    "Listing signals": "Sinais do anúncio",
    "Social presence check": "Verificação de presença social",
    "Click to drop down": "Clique para abrir",
    "Click to drop up": "Clique para fechar",
    "Click to see checks": "Clique para ver as verificações",
    "Click to hide checks": "Clique para ocultar as verificações",
    "Price vs market": "Preço vs mercado",
    "No price data available.": "Nenhum dado de preço disponível.",
    "Recommended checks": "Verificações recomendadas",
    "Risk Factors": "Fatores de risco",
    Serious: "Grave",
    "Pattern match": "Padrão identificado",
    "Worth noting": "Vale observar",
    Reviews: "Avaliações",
    "Contact (Facebook)": "Contato (Facebook)",
    "Contact (LinkedIn)": "Contato (LinkedIn)",
    "Contact (Web)": "Contato (Web)",

    // recommended checks: consumer marketplaces
    "Ask for a live video call": "Peça uma chamada de vídeo ao vivo",
    "Verify the item is physically in the seller's hands before sending any payment.":
      "Confirme que o produto está mesmo nas mãos do vendedor antes de enviar qualquer pagamento.",
    "Check IMEI on delivery": "Confira o IMEI na entrega",
    "Dial *#06# on the device and confirm the number matches what the seller declared at deal creation.":
      "Disque *#06# no aparelho e confirme que o número é o mesmo que o vendedor informou ao fechar o negócio.",
    "Do not pay to number in listing": "Não pague para o número do anúncio",
    "A phone number in the listing could route your payment outside Safely escrow protection.":
      "Um número de telefone no anúncio pode desviar seu pagamento para fora da proteção de garantia do Safely.",

    // recommended checks: B2B suppliers
    "Keep everything on the platform":
      "Mantenha tudo na plataforma",
    "Ask the supplier to list the exact product on the platform, and keep the chat and the payment there (for example Trade Assurance on Alibaba). WhatsApp or email leaves you with no record and no protection, and moving the deal off the platform is a common scam step. If the product isn't listed, ask why.":
      "Peça ao fornecedor para anunciar o produto exato na plataforma e mantenha a conversa e o pagamento lá (por exemplo, o Trade Assurance do Alibaba). WhatsApp ou e-mail deixam você sem registro e sem proteção, e levar o negócio para fora da plataforma é um passo comum em golpes. Se o produto não estiver anunciado, pergunte por quê.",
    "Pay only to an account in the company's name":
      "Pague só para uma conta no nome da empresa",
    "The account must be in the company's legal name, never a person's. Call your bank to confirm who holds the account before you send money. Never pay by crypto, Western Union, MoneyGram or gift cards.":
      "A conta precisa estar no nome legal da empresa, nunca no de uma pessoa. Ligue para o seu banco para confirmar quem é o titular da conta antes de enviar o dinheiro. Nunca pague com cripto, Western Union, MoneyGram ou cartão-presente.",
    "Stop if the bank details change":
      "Pare se os dados bancários mudarem",
    "If the account changes between payments, stop and check before paying. Changed bank details are a classic scam move. Check by calling a phone number you found yourself, not one in the message.":
      "Se a conta mudar entre um pagamento e outro, pare e confira antes de pagar. Dados bancários alterados são um golpe clássico. Confira ligando para um número que você mesmo encontrou, não para um que veio na mensagem.",
    "Get a proper invoice":
      "Peça uma fatura correta",
    "Ask for an invoice in the company's legal name, with its phone number and full address. The name must match the business licence and the bank account exactly.":
      "Peça uma fatura no nome legal da empresa, com telefone e endereço completo. O nome precisa ser exatamente igual ao da licença comercial e ao da conta bancária.",
    "Start with the smallest order":
      "Comece com o menor pedido possível",
    "Order one unit or a sample first, not a batch. Check it carefully before you order more.":
      "Peça primeiro uma unidade ou uma amostra, não um lote. Confira com cuidado antes de pedir mais.",
    "Ask for new photos and a video of the real item":
      "Peça fotos e um vídeo atuais do produto real",
    "Ask for photos and a short video of the exact unit you're buying, taken today, for example with today's date written on paper next to it.":
      "Peça fotos e um vídeo curto da unidade exata que você está comprando, feitos hoje, por exemplo com a data de hoje escrita num papel ao lado.",
    "Check the company's age yourself":
      "Confira você mesmo a idade da empresa",
    "Look up when the website was registered (free at safely.sh/tools), then ask the supplier what year they registered it. A wrong answer is a warning. Also compare years in business with staff: 10 years with only 2-3 staff doesn't add up.":
      "Veja quando o site foi registrado (grátis em safely.sh/tools) e pergunte ao fornecedor em que ano ele registrou. Uma resposta errada é um alerta. Compare também os anos de empresa com o número de funcionários: 10 anos com só 2 ou 3 funcionários não faz sentido.",
    "A video call proves nothing":
      "Uma chamada de vídeo não prova nada",
    "A phone or video call doesn't prove the company is real: scammers talk to buyers too. Trust records you can check, not how convincing someone sounds.":
      "Uma ligação ou chamada de vídeo não prova que a empresa é real: golpistas também falam com compradores. Confie em registros que você pode conferir, não em quanto alguém parece convincente.",
    "Use buyer protection if the platform offers it":
      "Use a proteção ao comprador, se a plataforma oferecer",
    "If the platform has protected payment (e.g. Trade Assurance on Alibaba), pay through it so the order is covered. If it has none, pay only by bank transfer to an account in the company's own name.":
      "Se a plataforma tem pagamento protegido (por exemplo, o Trade Assurance do Alibaba), pague por ele para o pedido ficar coberto. Se não tiver, pague só por transferência bancária para uma conta no nome da própria empresa.",
    "Match the business licence to the bank account":
      "Compare a licença comercial com a conta bancária",
    "Ask for the business licence and check that the company name on it matches the listing and the name on the bank account exactly.":
      "Peça a licença comercial e confira se o nome da empresa nela é exatamente igual ao do anúncio e ao da conta bancária.",
    "Confirm bank details by phone or video": "Confirme os dados bancários por telefone ou vídeo",
    "Before the first payment, and whenever bank details change, confirm them live with a contact you already know. Never act on changed details sent only by email.":
      "Antes do primeiro pagamento, e sempre que os dados bancários mudarem, confirme-os ao vivo com um contato que você já conhece. Nunca aceite dados alterados enviados só por e-mail.",
    "Order a sample first": "Peça uma amostra primeiro",
    "Pay for a sample and check its quality before placing a bulk order.":
      "Pague por uma amostra e confira a qualidade antes de fazer um pedido grande.",
    "Ask the supplier to show where they work and your goods live: the production line if they are a factory, the warehouse or office if they are a trader or shipping company. This confirms they really operate where they say.":
      "Peça ao fornecedor para mostrar onde trabalha e onde estão suas mercadorias: a linha de produção, se for uma fábrica; o armazém ou o escritório, se for um revendedor ou uma empresa de transporte. Assim você confirma que ele realmente opera onde diz.",
    "Do not pay by Western Union, MoneyGram or crypto":
      "Não pague por Western Union, MoneyGram ou cripto",
    "This supplier lists payment methods that cannot be reversed or traced to a company. Pay only by bank transfer to an account in the company's own name, or through the platform's protected payment.":
      "Este fornecedor aceita formas de pagamento que não podem ser estornadas nem rastreadas até uma empresa. Pague só por transferência bancária para uma conta no nome da própria empresa, ou pelo pagamento protegido da plataforma.",
    "Don't pay everything before shipment": "Não pague tudo antes do envio",
    "This supplier asks for the full price before the goods are shipped. Try to pay the balance only against a copy of the Bill of Lading, or use a Letter of Credit, and pay only to a bank account in the company's own name.":
      "Este fornecedor pede o valor total antes de enviar a mercadoria. Tente pagar o saldo só contra a cópia do conhecimento de embarque (Bill of Lading), ou use uma carta de crédito, e pague só para uma conta bancária no nome da própria empresa.",
    "Buy only from the brand owner or an authorised distributor":
      "Compre só do dono da marca ou de um distribuidor autorizado",
    "This product needs a licence or prescription, and fakes of it can be dangerous. Ask the supplier for a letter from the brand owner showing they are an authorised distributor, and check it with the brand owner directly. You may also need your own import licence.":
      "Este produto exige licença ou receita, e versões falsas podem ser perigosas. Peça ao fornecedor uma carta do dono da marca mostrando que ele é distribuidor autorizado e confirme diretamente com o dono da marca. Você também pode precisar da sua própria licença de importação.",
    "Check the licences before you order": "Confira as licenças antes de comprar",
    "This product needs a licence to sell or import. Make sure you are allowed to import it into your country, and ask the supplier for its export licence and any end-user certificate the sale needs before you pay.":
      "Este produto exige licença para ser vendido ou importado. Confirme que você pode importá-lo para o seu país e peça ao fornecedor a licença de exportação e qualquer certificado de usuário final exigido pela venda antes de pagar.",

    // recommended checks: a shop's own website
    "Pay only to the company's own bank account": "Pague só para a conta bancária da própria empresa",
    "Pay by bank transfer only to an account in the company's own name, never to a person. Ask for the bank details in writing and check that the name matches the company.":
      "Pague por transferência bancária só para uma conta no nome da própria empresa, nunca para uma pessoa. Peça os dados bancários por escrito e confira se o nome é o mesmo da empresa.",
    "Pay by card or PayPal": "Pague com cartão ou PayPal",
    "Card and PayPal payments can be disputed if the order never arrives or is not as described. Money sent by bank transfer, Pix, crypto or gift card cannot be got back.":
      "Pagamentos com cartão e PayPal podem ser contestados se o pedido não chegar ou não for como descrito. Dinheiro enviado por transferência bancária, Pix, cripto ou cartão-presente não pode ser recuperado.",
    "Read the return policy first": "Leia a política de devolução antes",
    "Check how returns and refunds work before you buy, and save a copy. If the shop has no clear return policy, ask before paying.":
      "Veja como funcionam as devoluções e os reembolsos antes de comprar e guarde uma cópia. Se a loja não tiver uma política de devolução clara, pergunte antes de pagar.",
    "Start with a small order": "Comece com um pedido pequeno",
    "Buy one item first and wait until it arrives as described before placing a bigger order.":
      "Compre um item primeiro e espere chegar como descrito antes de fazer um pedido maior.",
    "Keep proof of your order": "Guarde provas do seu pedido",
    "Save screenshots of the product page, the price and your order confirmation. You will need them for a refund or a dispute.":
      "Salve capturas de tela da página do produto, do preço e da confirmação do pedido. Você vai precisar delas para um reembolso ou uma contestação.",
    "Contact the shop before a big order": "Fale com a loja antes de um pedido grande",
    "Write to the email or phone number the shop gives and see if a real person answers. A shop that never replies is a warning sign.":
      "Escreva para o e-mail ou telefone que a loja informa e veja se uma pessoa real responde. Uma loja que nunca responde é um sinal de alerta.",
    "Buy only on the brand's real website": "Compre só no site oficial da marca",
    "This address copies a famous brand's name, but it is not the brand's own website. Type the brand's real address yourself and buy there instead.":
      "Este endereço copia o nome de uma marca famosa, mas não é o site oficial da marca. Digite você mesmo o endereço oficial da marca e compre lá.",
    "Don't pay by bank transfer, Pix or crypto": "Não pague por transferência bancária, Pix ou cripto",
    "This shop only shows ways to pay that cannot be reversed. Pay only by card or PayPal. If the shop does not accept them, do not buy.":
      "Esta loja só mostra formas de pagamento que não podem ser estornadas. Pague só com cartão ou PayPal. Se a loja não aceitar, não compre.",

    // ---------- check names (signal labels) ----------
    "Domain check": "Verificação de domínio",
    "Price analysis": "Análise de preço",
    "Urgency language": "Linguagem de urgência",
    "Deal off the platform": "Negociação fora da plataforma",
    "Advance payment request": "Solicitação de pagamento antecipado",
    "Duplicate listing": "Anúncio duplicado",
    "Listing detail": "Detalhes do anúncio",
    "Regulated product": "Produto regulamentado",
    "Image authenticity": "Autenticidade da imagem",
    "Overall legitimacy check": "Verificação geral de legitimidade",
    "Safely history": "Histórico no Safely",
    "Seller website check": "Verificação do site do vendedor",
    "Platform verification": "Verificação da plataforma",
    "Contact info": "Informações de contato",
    "Store page check": "Verificação da página da loja",
    "Seller track record": "Histórico do vendedor",
    "Registration consistency": "Consistência do registro",
    "Company profile completeness": "Completude do perfil da empresa",
    "Listing completeness": "Completude do anúncio",
    "Company details": "Dados da empresa",
    // Website check and outside records.
    "Website age": "Idade do site",
    "Company email": "E-mail da empresa",
    "Safe-browsing lists": "Listas de sites perigosos",
    "Business details": "Dados do negócio",
    "Shop policies": "Políticas da loja",
    "Payment at checkout": "Pagamento na compra",
    Prices: "Preços",
    "Sanctions lists": "Listas de sanções",
    "Company register (GLEIF)": "Registro de empresas (GLEIF)",
    "Website history": "Histórico do site",
    // Outside records section (tabs/intelligence.ts).
    "Outside records": "Registros externos",
    "What official lists, trade fairs and review sites say about this seller.":
      "O que listas oficiais, feiras e sites de avaliação dizem sobre este vendedor.",
    "Official lists": "Listas oficiais",
    Reputation: "Reputação",
    "Trade shows and chambers": "Feiras e câmaras de comércio",
    "Open on {site}": "Abrir em {site}",
    "Website traffic": "Tráfego do site",
    "Security certificate": "Certificado de segurança",
    "EU VAT number": "Número de IVA da UE",
    "US stock market (SEC)": "Bolsa dos EUA (SEC)",
    "US government register (SAM.gov)": "Registro do governo dos EUA (SAM.gov)",
    "Chamber of commerce": "Câmara de comércio",
    "Canton Fair": "Feira de Cantão",
    "HKTDC fair": "Feira HKTDC",
    "US trade show": "Feira nos EUA",
    "Brazil trade show": "Feira no Brasil",
    "France trade show": "Feira na França",
    "Trade shows": "Feiras",
    "Reclame Aqui": "Reclame Aqui",
    "BBB rating": "Nota no BBB",
    "China Customs AEO": "AEO da Alfândega da China",
    "Company number": "Número da empresa",
    "Official register": "Registro oficial",
    Website: "Site",

    // ---------- check results (signal values) ----------
    Detected: "Detectado",
    "None found": "Nenhum encontrado",
    Confirmed: "Confirmado",
    "No lookalike found": "Nenhuma imitação encontrada",
    "Under a month old": "Menos de um mês",
    "On the shop's domain": "No domínio da loja",
    "Can't receive email": "Não recebe e-mails",
    "Free email only": "Só e-mail gratuito",
    "Email on another domain": "E-mail em outro domínio",
    "No email shown": "Nenhum e-mail mostrado",
    "All 4 found": "Todas as 4 encontradas",
    "4 of 4 found": "4 de 4 encontradas",
    "3 of 4 found": "3 de 4 encontradas",
    "2 of 4 found": "2 de 4 encontradas",
    "1 of 4 found": "1 de 4 encontrada",
    "0 of 4 found": "0 de 4 encontradas",
    Shown: "Mostrados",
    Missing: "Faltando",
    Given: "Informado",
    "Pressure tactics": "Táticas de pressão",
    "Risky methods only": "Só métodos arriscados",
    "Not shown": "Não mostrado",
    "Not on the lists": "Fora das listas",
    "Listed as dangerous": "Listado como perigoso",
    "Too new to tell": "Novo demais para saber",
    "Online reviews": "Avaliações online",
    "Poor rating": "Avaliação ruim",
    "Good rating": "Boa avaliação",
    "Mixed rating": "Avaliação mista",
    "Few reviews": "Poucas avaliações",
    "Company age vs size": "Idade da empresa x tamanho",
    "Fits": "Combina",
    "New but very large": "Nova, mas muito grande",
    "Old but very small": "Antiga, mas muito pequena",
    "Not enough details": "Dados insuficientes",
    "Possible match": "Possível correspondência",
    "Online for years": "Online há anos",
    "Online for over a year": "Online há mais de um ano",
    "New online": "Novo na internet",
    "Not in the archive": "Fora do arquivo",
    "Top 1 million site": "No top 1 milhão de sites",
    "Not in the top 1 million": "Fora do top 1 milhão",
    "Certificate for years": "Certificado há anos",
    "Certificate for over a year": "Certificado há mais de um ano",
    "First certificate recent": "Primeiro certificado recente",
    "No certificate found": "Nenhum certificado encontrado",
    "Active VAT number": "Número de IVA ativo",
    "VAT number of another company": "Número de IVA de outra empresa",
    "VAT number not active": "Número de IVA inativo",
    "Listed company": "Empresa listada na bolsa",
    "Not on the stock market": "Fora da bolsa",
    "Registered with the US government": "Registrada no governo dos EUA",
    "Excluded by the US government": "Excluída pelo governo dos EUA",
    "Registration expired": "Registro vencido",
    "Not registered": "Não registrada",
    "Chamber member": "Membro da câmara",
    "Same name, other website": "Mesmo nome, outro site",
    "Canton Fair exhibitor": "Expositor da Feira de Cantão",
    "Claim not confirmed": "Afirmação não confirmada",
    "HKTDC exhibitor": "Expositor HKTDC",
    "Not recommended": "Não recomendada",
    "Bad reputation": "Reputação ruim",
    "Regular reputation": "Reputação regular",
    "Good reputation": "Reputação boa",
    "Great reputation": "Reputação ótima",
    "RA1000 reputation": "Reputação RA1000",
    "Not enough reviews": "Sem índice ainda",
    "A rating": "Nota A",
    "B rating": "Nota B",
    "C rating": "Nota C",
    "D rating": "Nota D",
    "F rating": "Nota F",
    "Not rated": "Sem nota",
    "AEO certified": "Certificada AEO",
    "Closed in the register": "Fechada no registro",
    "Same name, other country": "Mesmo nome, outro país",
    "Not in the register": "Fora do registro",
    "Valid format": "Formato válido",
    "Invalid number": "Número inválido",
    Active: "Ativa",
    Closed: "Fechada",
    "Other company name": "Nome de outra empresa",
    "Not found in the register": "Não encontrada no registro",
    "Not confirmed": "Não confirmado",
    Verified: "Verificado",
    Unverified: "Não verificado",
    "Not verified": "Não verificado",
    Suspicious: "Suspeito",
    Unregistered: "Não registrado",
    Registered: "Registrado",
    "Fully confirmed": "Totalmente confirmado",
    "Name confirmed only": "Só o nome confirmado",
    Unconfirmed: "Não confirmado",
    "Not offered": "Não oferecida",
    "No badge": "Sem selo",
    "Not provided": "Não informado",
    "Invalid date": "Data inválida",
    "Founded this year": "Fundada este ano",
    "Not shown on this platform": "Não exibido nesta plataforma",
    Specific: "Específico",
    Vague: "Vago",
    "Licence needed": "Exige licença",
    "Asks to leave the platform": "Pede para sair da plataforma",
    "Licence needed, not the maker": "Exige licença, não é o fabricante",
    "Untraceable payment": "Pagamento sem rastreio",
    "Full prepayment": "Pagamento total antecipado",
    "Not checked": "Não verificado",
    "Website found": "Site encontrado",
    "No website found": "Nenhum site encontrado",
    "Possible website found": "Possível site encontrado",
    "No store page found": "Nenhuma página de loja encontrada",
    "Couldn't be loaded": "Não carregou",
    "Candidates found": "Candidatos encontrados",
    "Scam mentions found": "Menções a golpe encontradas",
    "No presence found": "Nenhuma presença encontrada",
    "Checked by Alibaba": "Checado pelo Alibaba",
    "Checked by Made-in-China": "Checado pelo Made-in-China",
    "Licence checked": "Licença verificada",
    "Checked by Global Sources": "Checado pela Global Sources",
    "Trade show exhibitor": "Expositor em feiras",
    "Open a product to check this": "Abra um produto para verificar isto",
    "Paid membership": "Assinatura paga",
    "No recent orders": "Nenhum pedido recente",
    "Risky option listed": "Opção arriscada na lista",
    "Product range": "Linha de produtos",
    Certificates: "Certificados",
    "Commodity scam pattern": "Padrão de golpe com commodities",
    "Often used in scams": "Comum em golpes",
    "Look copied": "Parecem copiados",
    "Out of date": "Desatualizados",
    "Not listed": "Não informado",
    "Don't pay fees before an inspection":
      "Não pague taxas antes de uma inspeção",
    "Fake commodity sellers ask for fees, a deposit or document costs before anything ships. Pay nothing until the goods are inspected by a company you choose (such as SGS), and pay only by Letter of Credit.":
      "Vendedores falsos de commodities pedem taxas, depósito ou custos de documentos antes de qualquer envio. Não pague nada até que a mercadoria seja inspecionada por uma empresa escolhida por você (como a SGS) e pague somente por Carta de Crédito.",
    "Signal mix": "Resumo dos sinais",
    "Mostly: {type}": "Maioria: {type}",
    Good: "Bom",
    Info: "Informativo",
    Warning: "Atenção",
    "Red flag": "Alerta grave",
    "{n} of {total} cards": "{n} de {total} cartões",
    "Hover the ring to see each part.": "Passe o mouse no anel para ver cada parte.",
    "Info cards are not warnings, but each adds 5 points to the score (15 at most).":
      "Cartões informativos não são alertas, mas cada um soma 5 pontos ao risco (no máximo 15).",
    "New to Safely": "Novo no Safely",
    "Checked once before": "Verificado 1 vez antes",
    Normal: "Normal",
    Unverifiable: "Não verificável",
    Original: "Original",
    Unknown: "Desconhecido",
    "Not found": "Não encontrado",
    "This month": "Este mês",

    // ---------- checklist items ----------
    "Employee count": "Número de funcionários",
    "Sales revenue": "Receita de vendas",
    "Export percentage": "Percentual de exportação",
    "Unit price": "Preço unitário",
    "FOB price": "Preço FOB",
    "Minimum order quantity": "Quantidade mínima de pedido",
    "Payment type": "Forma de pagamento",
    "Preferred port": "Porto preferencial",
    "Production capacity": "Capacidade de produção",
    "Delivery timeframe": "Prazo de entrega",
    Incoterms: "Incoterms",
    "Packaging details": "Detalhes da embalagem",
    // ---------- WhatsApp chat check (chat/whatsapp.ts) ----------
    "A chat check counts as one scan.": "Uma verificação de conversa conta como uma verificação.",
    "All questions are answered or skipped.": "Todas as perguntas foram respondidas ou puladas.",
    "Ask": "Perguntar",
    "Ask next": "Pergunte agora",
    "Cancel": "Cancelar",
    "Change": "Mudar",
    "Check now": "Verificar agora",
    "Check this chat": "Verificar esta conversa",
    "Choose who you are checking in this chat.": "Escolha quem você está verificando nesta conversa.",
    "Choose your setup first": "Escolha sua configuração primeiro",
    "Copied. Paste it in the chat and send it.": "Copiado. Cole na conversa e envie.",
    "Copy the question and send it in the chat.": "Copie a pergunta e envie na conversa.",
    "Counts as one scan. You can check before every answer is in.": "Conta como uma verificação. Você pode verificar antes de ter todas as respostas.",
    "Free plan: the score and top 3 reasons. Every check is on the Team plan.": "Plano grátis: a pontuação e os 3 principais motivos. Todas as verificações estão no plano Team.",
    "From the chat: {quote}": "Da conversa: {quote}",
    "In Settings, choose whether you check vendors or merchants. The questions follow your choice.": "Em Configurações, escolha se você verifica fornecedores ou comerciantes. As perguntas seguem a sua escolha.",
    "Merchant": "Comerciante",
    "Merchant check": "Verificação de comerciante",
    "Needs at least the company name.": "Precisa pelo menos do nome da empresa.",
    "Open Settings": "Abrir Configurações",
    "Open a chat": "Abra uma conversa",
    "Open in dashboard": "Abrir no painel",
    "Open the chat with the vendor or merchant you want to check.": "Abra a conversa com o fornecedor ou comerciante que você quer verificar.",
    "Press Enter in WhatsApp to send it. Safely never sends messages for you.": "Aperte Enter no WhatsApp para enviar. O Safely nunca envia mensagens por você.",
    "Put in chat": "Colocar na conversa",
    "Safely couldn't reach its server. Please try again in a moment.": "O Safely não conseguiu falar com o servidor. Tente novamente em instantes.",
    "Safely shows you the questions to ask, one by one, and reads the answers in this chat. It reads only this chat, only while the check is open, and never sends messages for you.": "O Safely mostra as perguntas a fazer, uma por uma, e lê as respostas nesta conversa. Ele lê só esta conversa, só enquanto a verificação está aberta, e nunca envia mensagens por você.",
    "Save": "Salvar",
    "Sign in free to check the business you're chatting with. You get 5 free scans every month.": "Entre grátis para verificar a empresa com quem você está conversando. Você tem 5 verificações grátis por mês.",
    "Sign in to check chats": "Entre para verificar conversas",
    "Skip": "Pular",
    "This didn't work": "Não funcionou",
    "Try again": "Tentar novamente",
    "Type answer": "Digitar resposta",
    "Type the answer": "Digite a resposta",
    "Vendor": "Fornecedor",
    "Vendor check": "Verificação de fornecedor",
    "Vendor or merchant?": "Fornecedor ou comerciante?",
    "Waiting for the answer… Safely reads new messages in this chat.": "Esperando a resposta… O Safely lê as novas mensagens desta conversa.",
    "answered": "respondidas",
    "to ask": "a perguntar",
    "Questions": "Perguntas",
    "Skipped": "Pulada",
    "Asked": "Perguntada",
    "Not asked yet": "Ainda não perguntada",
    "WhatsApp chat": "Conversa do WhatsApp",
    "Reading the answers": "Lendo as respostas",
    "Checking the company": "Verificando a empresa",
    "Checking the email and phone": "Verificando o e-mail e o telefone",
    "Checking the bank details": "Verificando os dados bancários",
    "Checking this business. Usually under a minute.": "Verificando esta empresa. Normalmente menos de um minuto.",
    "Check these points before you go ahead.": "Confira estes pontos antes de seguir em frente.",
    "Don't go ahead with this business yet.": "Não siga em frente com esta empresa ainda.",
    "AI-read": "Lido por IA",
    "See all {n} in Details": "Ver os {n} em Detalhes",
    "Check these points before you approve.": "Confira estes pontos antes de aprovar.",
    "Don't approve this merchant yet.": "Não aprove este comerciante ainda.",
    "Don't pay this vendor yet.": "Não pague este fornecedor ainda.",
    "Email": "E-mail",
    "Had a problem with this merchant?": "Teve problema com este comerciante?",
    "Had a problem with this vendor?": "Teve problema com este fornecedor?",
    "Other records": "Outros registros",
    "Owner": "Dono",
    "Read these before you approve. Some may be about something else.": "Leia antes de aprovar. Alguns podem ser sobre outra coisa.",
    "Saved: you'll go ahead. Your team sees it on the dashboard.": "Salvo: você vai seguir em frente. Sua equipe vê isso no painel.",
    "Saved: you'll walk away. Your team sees it on the dashboard.": "Salvo: você vai desistir. Sua equipe vê isso no painel.",
    "See every question in Details": "Ver todas as perguntas em Detalhes",
    "{a} answered · {s} skipped · {u} not answered": "{a} respondidas · {s} puladas · {u} sem resposta",
    "under 1 min": "menos de 1 min",
    "{n} min": "{n} min",
    "Reply time per question": "Tempo de resposta por pergunta",
    "Average reply: {time}": "Resposta média: {time}",
    "Before you approve": "Antes de aprovar",
    "Check the owner's ID on a live video call": "Confira o documento do dono numa chamada de vídeo ao vivo",
    "Ask the owner to show their driver's license on a live video call and compare the face and the name with the license they sent. A photo alone can be borrowed or edited.": "Peça ao dono para mostrar a carteira de motorista numa chamada de vídeo ao vivo e compare o rosto e o nome com a carteira enviada. Uma foto sozinha pode ser emprestada ou editada.",
    "Call the business on a number you found yourself": "Ligue para a empresa num número que você mesmo encontrou",
    "Look up the business's phone number yourself (its website, Google Maps, a register) and call it. Don't use the number given in the chat.": "Procure você mesmo o telefone da empresa (site, Google Maps, um registro) e ligue. Não use o número dado na conversa.",
    "Pay out only to an account in the business's legal name": "Pague só para uma conta no nome jurídico da empresa",
    "The payout account must be in the business's legal name, never a person's. A personal account for a business is a common sign of a front company.": "A conta de pagamento deve estar no nome jurídico da empresa, nunca de uma pessoa. Uma conta pessoal para uma empresa é um sinal comum de empresa de fachada.",
    "Check that what they sell matches their website and statements": "Confira se o que vendem bate com o site e os extratos",
    "What the merchant says it sells should match its website and its past statements. A shop that says clothes but processes electronics or gift cards needs a closer look.": "O que o comerciante diz vender deve bater com o site e os extratos anteriores. Uma loja que diz vender roupas mas processa eletrônicos ou vale-presentes precisa de uma análise mais cuidadosa.",
    "Look at the business address yourself": "Veja o endereço da empresa você mesmo",
    "Check the address on Street View or visit it. A mailbox, a virtual office or an empty lot is a warning for a business that says it has a shop or a warehouse.": "Confira o endereço no Street View ou visite. Uma caixa postal, um escritório virtual ou um terreno vazio é um alerta para uma empresa que diz ter loja ou depósito.",
    "Start with low limits": "Comece com limites baixos",
    "For the first 90 days, set a cap on monthly volume or hold part of the payouts. Raise the limits once the merchant has a clean history with you.": "Nos primeiros 90 dias, limite o volume mensal ou retenha parte dos pagamentos. Aumente os limites quando o comerciante tiver um histórico limpo com você.",
    "Stop if the payout bank details change soon after approval": "Pare se os dados bancários mudarem logo após a aprovação",
    "A new payout account soon after approval is a common account takeover or bust-out trick. Confirm any change with the owner on a number you found yourself.": "Uma nova conta de pagamento logo após a aprovação é um golpe comum de tomada de conta. Confirme qualquer mudança com o dono num número que você mesmo encontrou.",
    "Watch chargebacks in the first months": "Acompanhe os chargebacks nos primeiros meses",
    "Check the merchant's chargebacks every month. Above 1% of sales needs a review; card networks start watching merchants at about this level.": "Confira os chargebacks do comerciante todo mês. Acima de 1% das vendas precisa de revisão; as bandeiras de cartão começam a vigiar comerciantes por volta desse nível.",
    "Reply times show for questions you ask during the check: with Put in chat, or the same question pasted in the chat. Answers you type yourself have no reply time.": "Os tempos de resposta aparecem para perguntas feitas durante a verificação: com Colocar na conversa, ou a mesma pergunta colada na conversa. Respostas que você mesmo digita não têm tempo de resposta.",
    "Documents or details looked fake": "Documentos ou dados pareciam falsos",
    "Not the business it said it was": "Não era a empresa que dizia ser",
    "Stopped replying": "Parou de responder",
    "Thank you for warning other Safely users.": "Obrigado por alertar outros usuários do Safely.",
    "Took money and disappeared": "Pegou o dinheiro e sumiu",
    "You already reported this merchant.": "Você já denunciou este comerciante.",
    "You already reported this vendor.": "Você já denunciou este fornecedor.",
    "You reported this merchant.": "Você denunciou este comerciante.",
    "You reported this vendor.": "Você denunciou este fornecedor.",
    "Report this vendor": "Denunciar este fornecedor",
    "Report this merchant": "Denunciar este comerciante",
    "Your report warns other Safely users who check this vendor.": "Sua denúncia alerta outros usuários do Safely que verificam este fornecedor.",
    "Your report warns other Safely users who check this merchant.": "Sua denúncia alerta outros usuários do Safely que verificam este comerciante.",
    "Asked · waiting for the answer": "Perguntada · esperando a resposta",
    "Check": "Verificar",
    "Check again": "Verificar de novo",
    "Start over": "Começar de novo",
    "{done} of {total} answered": "{done} de {total} respondidas",
    // ---------- One result screen for every site (core/view.ts) ----------
    "1 checked": "1 verificado",
    "{n} checked": "{n} verificados",
    "1 needs a look": "1 precisa de atenção",
    "{n} need a look": "{n} precisam de atenção",
    "Clear": "Limpo",
    "{n} clear": "{n} limpos",
    "1 site": "1 site",
    "{n} sites": "{n} sites",
    "None": "Nenhum",
    "About this merchant": "Sobre este comerciante",
    "About this vendor": "Sobre este fornecedor",
    "About this supplier": "Sobre este fornecedor",
    "About this shop": "Sobre esta loja",
    "All {total} checks": "Todas as {total} verificações",
    "Answered": "Respondidas",
    "Ask again": "Perguntar de novo",
    "Ask first": "Pergunte primeiro",
    "Check 1 thing before you pay.": "Confira 1 ponto antes de pagar.",
    "Check {n} things before you pay.": "Confira {n} pontos antes de pagar.",
    "Check 1 thing before you approve.": "Confira 1 ponto antes de aprovar.",
    "Check {n} things before you approve.": "Confira {n} pontos antes de aprovar.",
    "Checked in 1 second": "Verificado em 1 segundo",
    "Clear all answers": "Apaga todas as respostas",
    "Company": "Empresa",
    "Full report on the dashboard": "Relatório completo no painel",
    "In your scan history: every check and the PDF": "No seu histórico: todas as verificações e o PDF",
    "Keep the answers, change what's new": "Mantém as respostas, mude o que for novo",
    "More": "Mais",
    "More questions": "Mais perguntas",
    "Needed to check": "Necessária para verificar",
    "Needs the company name · uses 1 scan": "Precisa do nome da empresa · usa 1 verificação",
    "Not sent yet": "Ainda não enviada",
    "Online": "Online",
    "Press Enter in WhatsApp to send it.": "Aperte Enter no WhatsApp para enviar.",
    "Replies in": "Responde em",
    "Reply-time chart, chat quotes, documents, PDF": "Gráfico de respostas, trechos da conversa, documentos, PDF",
    "Result": "Resultado",
    "Safely looks it up in business records, sanction lists and scam reports.": "O Safely procura esse nome em registros de empresas, listas de sanções e denúncias de golpe.",
    "Safely visits": "Visitas no Safely",
    "Send in WhatsApp": "Enviar no WhatsApp",
    "Sent": "Enviada",
    "Sent · waiting for the answer": "Enviada · esperando a resposta",
    "Shop check": "Verificação de loja",
    "Supplier check": "Verificação de fornecedor",
    "Uses 1 scan. You can check before every answer is in.": "Usa 1 verificação. Você pode verificar antes de todas as respostas chegarem.",
    "What to do now": "O que fazer agora",
    "What you should know": "O que você precisa saber",
    "What to do now, reply times, all {total} checks, outside records and the full report on the dashboard are on the Team and Enterprise plans.": "O que fazer agora, tempos de resposta, todas as {total} verificações, registros externos e o relatório completo no painel estão nos planos Team e Enterprise.",
    "{a} of {t}": "{a} de {t}",
    "~{n} min": "~{n} min",
    "Notes": "Observações",
    "Show all {n}": "Ver todos os {n}",
    // The new look (31 Dec)
    "{p} supplier": "Fornecedor no {p}",
    "{n} fine": "{n} ok",
    "1 warning": "1 alerta",
    "{n} warnings": "{n} alertas",
    "{n} serious": "{n} graves",
    "plus 1 more looks fine": "e mais 1 parece ok",
    "plus {n} more look fine": "e mais {n} parecem ok",
    "Nothing needs a look": "Nada precisa de atenção",
    "Every check looks fine. The full report has the details.": "Todas as verificações parecem ok. O relatório completo tem os detalhes.",
    "{done} of {total} done \u00b7 tick as you go": "{done} de {total} feitos \u00b7 marque ao avan\u00e7ar",
    "Full report": "Relat\u00f3rio",
    "Checking": "Verificando",
    "this supplier": "este fornecedor",
    "this website": "este site",
    "Usually a few seconds": "Costuma levar poucos segundos",
    "Usually 10 to 20 seconds": "Costuma levar de 10 a 20 segundos",
    "You can close this. The result waits on the button.": "Pode fechar. O resultado espera no bot\u00e3o.",
    "answers in.": "respostas recebidas.",
    "The company name comes first.": "O nome da empresa vem primeiro.",
    "You can check now, or ask more.": "Voc\u00ea j\u00e1 pode verificar, ou perguntar mais.",
    "All asked": "Tudo perguntado",
    "Every question is asked. Check when you're ready.": "Todas as perguntas foram feitas. Verifique quando quiser.",
    "Check this business": "Verificar esta empresa",
    "Send": "Enviar",
    "Waiting": "Aguardando",
    "Skipped \u00b7 tap \u21bb to ask later": "Pulada \u00b7 toque em \u21bb para perguntar depois",
    "Next question": "Pr\u00f3xima pergunta",
    "this business": "esta empresa",
    "Usually under a minute": "Costuma levar menos de um minuto",
    "{n} steps": "{n} passos",
    "Checking…": "Verificando…",
    "Didn't finish": "Não terminou",
    "No scans left": "Sem verificações",
    "Sign in": "Entrar",
    "1 of {total} checks needs a look": "1 de {total} verificações precisa de atenção",
    "All {total} checks look fine": "Todas as {total} verificações parecem boas",
    "{n} of {total} checks need a look": "{n} de {total} verificações precisam de atenção",
    "Ask this first": "Pergunte isto primeiro",
    "Full report & PDF": "Relatório completo e PDF",
    "Next steps, the full report and the PDF are on Team.": "Próximos passos, o relatório completo e o PDF estão no plano Team.",
    "Other questions": "Outras perguntas",
    "Report": "Denunciar",
    "See what to do next": "Veja o que fazer a seguir",
    "Why": "Por quê",
    "replies in under 1 min": "responde em menos de 1 min",
    "replies in ~{n} min": "responde em ~{n} min",
    "risk score": "pontuação de risco",
    "Not given or not checked": "Não informado ou não verificado",
  };

  const PT_MONTHS = [
    "janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
  ];

  // Results that carry a number ("3/9 fields provided", "About 11 years").
  const plural = (n: string, one: string, many: string) => (n === "1" ? one : many);
  const PT_PATTERNS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
    [/^(\d+)\/(\d+) fields provided$/, (m) => m[1] + "/" + m[2] + " campos preenchidos"],
    [/^About (\d+) years?$/, (m) => "Cerca de " + m[1] + plural(m[1], " ano", " anos")],
    [
      /^(\d+) years? (?:and )?(\d+) months?$/,
      (m) =>
        m[1] + plural(m[1], " ano", " anos") + " e " + m[2] + plural(m[2], " mês", " meses"),
    ],
    [/^(\d+) years?$/, (m) => m[1] + plural(m[1], " ano", " anos")],
    [/^(\d+) months?$/, (m) => m[1] + plural(m[1], " mês", " meses")],
    [/^Checked (\d+) times before$/, (m) => "Verificado " + m[1] + " vezes antes"],
    [/^(\d+) prior checks?$/, (m) => m[1] + plural(m[1], " verificação anterior", " verificações anteriores")],
    [/^([\d.]+) rating, (\d+) listings$/, (m) => "Nota " + m[1] + ", " + m[2] + " anúncios"],
    [/^(\d+) orders?, ([\d.]+) rating$/, (m) => m[1] + plural(m[1], " pedido", " pedidos") + ", nota " + m[2]],
    [/^(\d+) orders?$/, (m) => m[1] + plural(m[1], " pedido", " pedidos")],
    [/^(.+) member$/, (m) => "Membro " + m[1]],
  ];

  function isLang(value: unknown): value is Lang {
    return typeof value === "string" && (LANGS as string[]).indexOf(value) !== -1;
  }

  function chromeLang(): Lang {
    const code = (navigator.language || "").toLowerCase();
    return code.indexOf("pt") === 0 ? "pt-br" : "en";
  }

  let lang: Lang = chromeLang();

  function fill(text: string, vars?: Record<string, string | number>): string {
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, (whole, key) =>
      Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole,
    );
  }

  function translate(en: string): string {
    if (lang !== "pt-br" || !en) return en;
    if (Object.prototype.hasOwnProperty.call(PT, en)) return PT[en];
    for (const [pattern, build] of PT_PATTERNS) {
      const match = en.match(pattern);
      if (match) return build(match);
    }
    return en;
  }

  function t(en: string, vars?: Record<string, string | number>): string {
    return fill(translate(en), vars);
  }

  // "November 14" style date for the scan-limit message.
  function monthDay(month: number, day: number): string | null {
    if (lang !== "pt-br") return null;
    return day + " de " + PT_MONTHS[month - 1];
  }

  function announce(): void {
    window.dispatchEvent(new CustomEvent("safely-lang-changed", { detail: { lang } }));
  }

  function setLang(next: string): void {
    if (!isLang(next) || next === lang) return;
    lang = next;
    try {
      chrome.storage.local.set({ [STORAGE_KEY]: next });
    } catch (e) {
      // Saving can fail if the extension was just reloaded; the panel
      // still switches for this page.
    }
    announce();
  }

  // Resolves once the saved choice has been read. A scan waits for
  // this, so it always asks for the right language.
  const ready: Promise<Lang> = new Promise((resolve) => {
    try {
      chrome.storage.local.get(STORAGE_KEY, (result) => {
        const saved = result ? result[STORAGE_KEY] : undefined;
        if (isLang(saved) && saved !== lang) {
          lang = saved;
          announce();
        }
        resolve(lang);
      });
    } catch (e) {
      resolve(lang);
    }
  });

  // A choice made in another tab applies here too.
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[STORAGE_KEY]) return;
      const next = changes[STORAGE_KEY].newValue;
      if (isLang(next) && next !== lang) {
        lang = next;
        announce();
      }
    });
  } catch (e) {
    // No storage events available: the language just stays as it is.
  }

  (window as any).__safelyI18n = {
    t,
    monthDay,
    setLang,
    ready,
    getLang: (): Lang => lang,
  };
})();
