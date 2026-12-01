import type { InterfaceLocale } from "@/lib/interface-locale";

type GuideCopy = {
    blog: string;
    help: string;
    about: string;
    search: string;
    empty: string;
    intro: string;
    guides: [string, string, string][];
};

// Each entry is a complete article: its heading and two steps in the actual workspace.
export const guideCopy = {
    "zh-CN": {
        blog: "创作手记",
        help: "使用帮助",
        about: "关于",
        search: "搜索使用方法",
        empty: "没有找到相关文章",
        intro: "映雪提供短剧创作、无限画布和商品图像与视频制作。个人和团队可以在同一工作台管理素材、镜头与成片。",
        guides: [
            [
                "从参考片制作一条同款视频",
                "在「AI 视频模板」播放原片，选中想复用的镜头，再点「做同款」。工作台会载入参考片和预设，你可以更换图片、提示词和支持参考视频的模型。",
                "选定时长后点「单条购买」，核对本次生成的人民币报价和支付方式。支付确认后，在视频工作台的任务列表查看进度和成片。",
            ],
            [
                "用导演台摆镜头，用世界引擎做预演",
                "打开「3D 导演台」，选择场景模板，摆放演员和道具，将机位移到要拍摄的角度。选中物体可分别调整位置和朝向。",
                "「世界引擎」打开动画时间线。在世界面板调整时间、天气与地面，设置相机或演员的关键帧，播放检查运镜。",
            ],
            [
                "给团队购买席位并设置月预算",
                "在「价格与套餐」选择团队、会员档位、周期和席数。首次至少购买两席，付款前会显示总价。每支付 1 元，团队资金池到账 100 积分。",
                "所有者在团队的「成员与邀请」通过账号或已验证邮箱邀请成员，并可分别设置月预算。成员在团队空间生成时使用团队积分。",
            ],
        ],
    },
    "zh-HK": {
        blog: "創作手記",
        help: "使用說明",
        about: "關於",
        search: "搜尋使用方法",
        empty: "沒有相關文章",
        intro: "映雪提供短劇、無限畫布及商品圖像與影片製作。個人和團隊可在工作台管理素材、鏡頭與成片。",
        guides: [
            [
                "從參考片製作同款影片",
                "在「AI 影片模板」播放原片，選擇鏡頭並按「做同款」。工作台會載入參考片和預設，可更換圖片、提示詞及支援參考影片的模型。",
                "選擇時長後按「單條購買」，核對人民幣報價和付款方式。付款確認後可在影片工作台的任務列表查看進度與成片。",
            ],
            ["以導演台佈置鏡頭，在世界引擎預演", "開啟 3D 導演台，選擇場景模板，放置演員和道具，再調整機位。每個物件的位置與方向均可獨立修改。", "世界引擎會開啟動畫時間線。調整時間、天氣和地面，設定攝影機或演員的關鍵影格，再播放預演。"],
            ["購買團隊席位及設定每月預算", "在價格與套餐選擇團隊、方案、週期和席數。首購最少兩席，付款前可查看總額。每付人民幣 1 元，團隊可得 100 積分。", "擁有人可在成員與邀請以帳戶或已驗證電郵邀請成員，並設定每人月預算。團隊空間內的生成使用團隊積分。"],
        ],
    },
    "zh-TW": {
        blog: "創作手記",
        help: "使用說明",
        about: "關於",
        search: "搜尋操作方式",
        empty: "找不到相關文章",
        intro: "映雪提供短劇、無限畫布及商品圖像與影片製作。個人和團隊可在工作區管理素材、鏡頭與成片。",
        guides: [
            [
                "使用參考影片製作同款",
                "在 AI 影片範本播放原片，選擇鏡頭並開啟同款工作區。範本會載入參考影片與預設，可更換圖片、提示詞和支援參考影片的模型。",
                "選擇片長並購買單支影片，確認人民幣報價與付款方式。付款確認後，可在影片工作區的任務清單查看進度及成片。",
            ],
            ["在導演台安排鏡位，到世界引擎預演", "在 3D 導演台選擇場景範本，擺放演員和道具，調整攝影機位置。選取物件即可調整位置與面向。", "世界引擎會開啟動畫時間軸。調整時間、天氣和地面，設定攝影機或演員的關鍵影格，再播放檢查運鏡。"],
            [
                "購買團隊席次並設定每月預算",
                "在價格與方案選擇團隊、等級、週期與席次。首次至少兩席，付款前可核對總額。每付人民幣 1 元，團隊可得 100 點。",
                "擁有者可在成員與邀請使用帳號或已驗證的電子郵件邀請成員，並設定個別月預算。團隊工作區內的生成使用團隊點數。",
            ],
        ],
    },
    "en-US": {
        blog: "Creator journal",
        help: "Help",
        about: "About",
        search: "Search guides",
        empty: "No matching articles",
        intro: "Yingxue is a workspace for short dramas, canvas projects and product media. Individuals and teams can manage assets, shots and finished videos together.",
        guides: [
            [
                "Make a video from a reference clip",
                "Preview the source in AI video templates and choose Remix. The workbench loads the reference and preset. Adjust your images, prompt and a model that accepts a video reference.",
                "Choose a duration and Buy one video. Review the CNY quote and payment method. Once payment is confirmed, follow the result in the video workbench’s task list.",
            ],
            [
                "Stage a shot and rehearse its motion",
                "Open the 3D director, choose a scene and place the cast and props. Position the camera, then select objects to adjust their position and orientation.",
                "World engine opens the animation timeline. Set time of day, weather and ground in the world panel. Add camera or actor keyframes and play back the move.",
            ],
            [
                "Buy seats and set a team budget",
                "In Pricing choose the team, plan, billing period and seat count. The first purchase has a two-seat minimum. Review the total before paying. Each CNY 1 adds 100 team credits.",
                "The owner can invite existing accounts by username or verified email under Members and invitations, and set a monthly budget for each member. Generation in the team workspace uses the team wallet.",
            ],
        ],
    },
    "ja-JP": {
        blog: "制作ノート",
        help: "ヘルプ",
        about: "このサイトについて",
        search: "ガイドを検索",
        empty: "該当する記事がありません",
        intro: "映雪は短編ドラマ、キャンバス、商品画像・動画の制作環境です。個人やチームで素材、カット、完成動画を管理できます。",
        guides: [
            [
                "参照映像から動画を作る",
                "AI 動画テンプレートで元映像を再生し、同じ形式で作成を選びます。作業画面に参照映像とプリセットが入ったら、画像、指示文、参照動画に対応するモデルを選びます。",
                "長さを指定して動画を1本購入します。人民元の見積もりと支払い方法を確認し、支払いが確定したら動画作業画面のタスク一覧で結果を確認します。",
            ],
            [
                "3D で配置とカメラワークを確認する",
                "3D ディレクターでシーンを選び、人物・小道具・カメラを配置します。個々のオブジェクトを選ぶと位置と向きを調整できます。",
                "ワールドエンジンでタイムラインを開きます。時間帯、天候、地面を設定し、カメラや人物のキーフレームを追加して再生します。",
            ],
            [
                "チームの席を購入し月額予算を設定する",
                "料金画面でチーム、プラン、期間、席数を選びます。初回は2席からで、決済前に合計額が表示されます。1人民元につきチームに100ポイント付与されます。",
                "所有者はメンバー画面でユーザー名か認証済みメールを使って招待し、個別に月予算を設定できます。チーム内での生成にはチームの残高を使います。",
            ],
        ],
    },
    "ko-KR": {
        blog: "제작 노트",
        help: "도움말",
        about: "소개",
        search: "이용 안내 검색",
        empty: "일치하는 글이 없습니다",
        intro: "잉쉐는 숏드라마, 캔버스 프로젝트, 상품 이미지와 영상을 만드는 작업 공간입니다. 개인과 팀이 소재, 쇼트, 완성 영상을 관리할 수 있습니다.",
        guides: [
            [
                "참고 영상으로 같은 형식의 영상 만들기",
                "AI 영상 템플릿에서 원본을 재생한 뒤 리믹스를 선택합니다. 작업 공간에 참고 영상과 프리셋이 열리면 이미지, 프롬프트, 참고 영상을 지원하는 모델을 선택합니다.",
                "길이를 정하고 영상 1개 구매를 선택합니다. 위안화 견적과 결제 수단을 확인하세요. 결제가 확인되면 영상 작업 목록에서 진행 상황과 결과를 볼 수 있습니다.",
            ],
            [
                "3D 장면 배치와 카메라 움직임 연습",
                "3D 디렉터에서 장면을 고르고 인물과 소품을 배치한 다음 카메라를 옮깁니다. 각 물체의 위치와 방향을 따로 조절할 수 있습니다.",
                "월드 엔진은 애니메이션 타임라인을 엽니다. 시간대, 날씨, 지면을 정하고 카메라나 인물의 키프레임을 넣어 재생하세요.",
            ],
            [
                "팀 좌석 구매와 월 예산 설정",
                "요금 페이지에서 팀, 등급, 기간, 좌석 수를 고릅니다. 첫 구매는 2석부터이며 결제 전 총액을 확인할 수 있습니다. 1위안당 팀에 100포인트가 적립됩니다.",
                "소유자는 멤버 및 초대에서 계정명이나 인증된 이메일로 멤버를 초대하고 각자의 월 예산을 정합니다. 팀 공간에서 생성할 때는 팀 잔액을 사용합니다.",
            ],
        ],
    },
    "es-ES": {
        blog: "Cuaderno de creación",
        help: "Ayuda",
        about: "Acerca de",
        search: "Buscar guías",
        empty: "No hay artículos coincidentes",
        intro: "Yingxue permite crear series cortas, proyectos en lienzo e imágenes y vídeos de productos. Cada persona o equipo puede organizar sus recursos, planos y vídeos terminados.",
        guides: [
            [
                "Crear un vídeo a partir de un clip",
                "Reproduce el original en Plantillas de vídeo y abre su remezcla. Revisa el clip y el preajuste, cambia las imágenes y la instrucción y elige un modelo que admita vídeo de referencia.",
                "Selecciona la duración y la compra de un vídeo. Revisa el importe en CNY y el medio de pago. Al confirmarse el pago, el resultado aparece en las tareas del taller de vídeo.",
            ],
            [
                "Preparar un plano y ensayar el movimiento",
                "En el director 3D elige una escena, coloca el reparto y los objetos y ajusta la cámara. Selecciona cada elemento para cambiar su posición y orientación.",
                "El motor de mundos abre la línea de tiempo. Ajusta la hora, el tiempo y el terreno. Añade fotogramas clave a la cámara o al reparto y reproduce la secuencia.",
            ],
            [
                "Comprar plazas y asignar presupuestos",
                "En Precios elige equipo, plan, periodo y plazas. La primera compra requiere dos plazas como mínimo. Comprueba el total. Cada CNY pagado añade 100 créditos al equipo.",
                "El propietario invita a cuentas existentes por nombre o correo verificado y define el presupuesto mensual de cada miembro. Las generaciones del equipo se cobran a su monedero.",
            ],
        ],
    },
    "pt-BR": {
        blog: "Caderno de criação",
        help: "Ajuda",
        about: "Sobre",
        search: "Pesquisar guias",
        empty: "Nenhum artigo encontrado",
        intro: "O Yingxue reúne séries curtas, projetos em tela e imagens e vídeos de produtos. Pessoas e equipes podem organizar materiais, planos e vídeos finalizados.",
        guides: [
            [
                "Criar um vídeo a partir de uma referência",
                "Reproduza o original nos modelos de vídeo e abra o remix. Confira o clipe e o preset, ajuste as imagens e o prompt e escolha um modelo compatível com vídeo de referência.",
                "Defina a duração e compre um vídeo. Confira o valor em CNY e a forma de pagamento. Após a confirmação, acompanhe o resultado na lista de tarefas de vídeo.",
            ],
            [
                "Montar um plano e ensaiar o movimento",
                "No diretor 3D, escolha uma cena, posicione elenco e objetos e ajuste a câmera. Selecione cada elemento para mudar a posição e a orientação.",
                "O motor de mundos abre a linha do tempo. Ajuste horário, clima e terreno. Adicione quadros-chave à câmera ou aos atores e reproduza a sequência.",
            ],
            [
                "Comprar assentos e definir orçamentos",
                "Em Preços, escolha equipe, plano, período e assentos. A primeira compra exige pelo menos dois assentos. Confira o total. Cada CNY pago rende 100 créditos à equipe.",
                "O proprietário convida contas existentes pelo nome ou e-mail verificado e define um orçamento mensal por membro. As gerações no espaço da equipe usam o saldo compartilhado.",
            ],
        ],
    },
    "fr-FR": {
        blog: "Carnet de création",
        help: "Aide",
        about: "À propos",
        search: "Rechercher un guide",
        empty: "Aucun article trouvé",
        intro: "Yingxue réunit la création de séries courtes, les projets sur canevas et les médias produits. Les créateurs et les équipes y organisent leurs ressources, leurs plans et leurs films.",
        guides: [
            [
                "Créer une vidéo à partir d’un extrait",
                "Visionnez l’original dans les modèles vidéo, puis ouvrez son remix. L’atelier charge la référence et le préréglage. Ajustez vos images, la consigne et le modèle compatible avec une référence vidéo.",
                "Choisissez la durée et l’achat à l’unité. Vérifiez le montant en CNY et le moyen de paiement. Une fois le paiement confirmé, suivez le résultat dans les tâches vidéo.",
            ],
            [
                "Composer un plan et répéter le mouvement",
                "Dans le studio 3D, choisissez une scène et placez personnages, accessoires et caméra. Sélectionnez chaque objet pour régler sa position et son orientation.",
                "Le moteur de mondes ouvre la timeline. Réglez l’heure, la météo et le sol. Ajoutez des images clés pour la caméra ou les acteurs et lancez la lecture.",
            ],
            [
                "Acheter des places et définir les budgets",
                "Dans les tarifs, choisissez équipe, formule, période et nombre de places. Le premier achat exige deux places minimum. Vérifiez le total. Chaque CNY versé ajoute 100 crédits à l’équipe.",
                "Le propriétaire invite les comptes existants par identifiant ou e-mail vérifié et peut fixer un budget mensuel par membre. Les générations de l’équipe utilisent le portefeuille commun.",
            ],
        ],
    },
    "de-DE": {
        blog: "Werkstattjournal",
        help: "Hilfe",
        about: "Über uns",
        search: "Anleitungen suchen",
        empty: "Keine passenden Beiträge",
        intro: "Yingxue ist ein Arbeitsbereich für Kurzserien, Canvas-Projekte und Produktbilder und -videos. Einzelpersonen und Teams verwalten hier ihre Medien, Einstellungen und fertigen Filme.",
        guides: [
            [
                "Ein Video mit einer Clipvorlage erstellen",
                "Spiele das Original unter Videovorlagen ab und öffne den Remix. Die Werkstatt lädt Clip und Voreinstellung. Passe Bilder und Prompt an und wähle ein Modell mit Videoreferenz.",
                "Wähle die Länge und den Einzelkauf. Prüfe den Preis in CNY und die Zahlungsart. Nach bestätigter Zahlung findest du den Fortschritt und das Ergebnis in den Videoaufträgen.",
            ],
            [
                "Eine Einstellung aufbauen und die Bewegung proben",
                "Wähle im 3D-Regiepult eine Szene und platziere Figuren, Requisiten und Kamera. Position und Ausrichtung lassen sich für jedes Objekt einstellen.",
                "Die Welt-Engine öffnet die Animationszeitleiste. Stelle Tageszeit, Wetter und Boden ein. Setze Keyframes für Kamera oder Figuren und spiele die Bewegung ab.",
            ],
            [
                "Teamplätze kaufen und Monatsbudgets festlegen",
                "Wähle unter Preise das Team, den Tarif, den Zeitraum und die Plätze. Beim ersten Kauf sind zwei Plätze das Minimum. Prüfe den Gesamtbetrag. Pro CNY erhält das Team 100 Punkte.",
                "Der Eigentümer lädt vorhandene Konten per Benutzername oder bestätigter E-Mail ein und kann für jedes Mitglied ein Monatsbudget festlegen. Aufträge im Team nutzen das gemeinsame Guthaben.",
            ],
        ],
    },
} satisfies Record<InterfaceLocale, GuideCopy>;
