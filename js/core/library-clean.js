// Удаляем только узнаваемые служебные фрагменты страницы, не игровые правила.
export function cleanArticleText(value) {
  let text = String(value ?? '');
  text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '');
  text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  // Футер выгрузки next.dnd.su: JavaScript, комментарии, галерея и код сайта.
  // Отсекаем только сочетание двух сигнатур, чтобы не удалить обычный текст.
  const footer = /(?:^|\n)\s*document\.addEventListener\(['"]DOMContentLoaded['"][\s\S]*?window\.commentsAccess\s*=/i.exec(text);
  if (footer && /(?:const\s+COMPENDIUM\s*=|window\.gallery_access\s*=|DnD\.su\s*©)/i.test(text.slice(footer.index))) {
    text = text.slice(0, footer.index);
  }
  return text.trim();
}
