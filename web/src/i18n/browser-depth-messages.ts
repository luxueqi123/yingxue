import { interfaceLocales } from "@/lib/interface-locale-ids";

type Row<T extends readonly string[] = typeof interfaceLocales> = { readonly [K in keyof T]: string };
const rows = {
    local: ["浏览器本地处理", "瀏覽器本機處理", "瀏覽器本機處理", "Process in browser", "ブラウザーで処理", "브라우저에서 처리", "Procesar en el navegador", "Processar no navegador", "Traiter dans le navigateur", "Im Browser verarbeiten"],
    remote: ["渠道模型", "渠道模型", "渠道模型", "Hosted model", "クラウドモデル", "호스팅 모델", "Modelo alojado", "Modelo hospedado", "Modèle hébergé", "Gehostetes Modell"],
    title: ["相对深度视频", "相對深度影片", "相對深度影片", "Relative depth video", "相対深度動画", "상대 깊이 동영상", "Vídeo de profundidad relativa", "Vídeo de profundidade relativa", "Vidéo de profondeur relative", "Video mit relativer Tiefe"],
    start: ["开始提取", "開始提取", "開始擷取", "Extract depth", "深度を抽出", "깊이 추출", "Extraer profundidad", "Extrair profundidade", "Extraire la profondeur", "Tiefe extrahieren"],
    loading: [
        "加载模型和编解码器",
        "載入模型及編解碼器",
        "載入模型與編解碼器",
        "Loading model and codecs",
        "モデルとコーデックを読み込み中",
        "모델 및 코덱 로딩 중",
        "Cargando modelo y códecs",
        "Carregando modelo e codecs",
        "Chargement du modèle et des codecs",
        "Modell und Codecs werden geladen",
    ],
    decoding: ["读取视频帧", "讀取影片影格", "讀取影片影格", "Decoding frames", "フレームを読み込み中", "프레임 디코딩 중", "Decodificando fotogramas", "Decodificando quadros", "Décodage des images", "Frames werden dekodiert"],
    frames: ["逐帧提取", "逐格提取", "逐格擷取", "Estimating depth", "深度を推定中", "깊이 추정 중", "Estimando profundidad", "Estimando profundidade", "Estimation de la profondeur", "Tiefe wird geschätzt"],
    encoding: [
        "编码深度视频",
        "編碼深度影片",
        "編碼深度影片",
        "Encoding depth video",
        "深度動画をエンコード中",
        "깊이 동영상 인코딩 중",
        "Codificando vídeo de profundidad",
        "Codificando vídeo de profundidade",
        "Encodage de la vidéo de profondeur",
        "Tiefenvideo wird kodiert",
    ],
    save: ["添加到画布", "加入畫布", "加入畫布", "Add to canvas", "キャンバスに追加", "캔버스에 추가", "Añadir al lienzo", "Adicionar à tela", "Ajouter au canevas", "Zur Leinwand hinzufügen"],
    download: ["下载 MP4", "下載 MP4", "下載 MP4", "Download MP4", "MP4をダウンロード", "MP4 다운로드", "Descargar MP4", "Baixar MP4", "Télécharger le MP4", "MP4 herunterladen"],
} satisfies Record<string, Row>;

export function browserDepthMessages(locale: (typeof interfaceLocales)[number]) {
    const index = interfaceLocales.indexOf(locale);
    return Object.fromEntries(Object.entries(rows).map(([id, values]) => [id, values[index]]));
}
