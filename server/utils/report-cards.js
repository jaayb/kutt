const groups = [
  ["links", "Link performance", [["link", "Short links"], ["folder", "Folders"], ["tag", "Tags"]]],
  ["sources", "Traffic sources", [
    ["referrer_host", "Referrers"], ["social_referrer", "Social"], ["utm_source", "UTM source"],
    ["utm_medium", "Medium"], ["utm_campaign", "Campaign"], ["utm_content", "Content"], ["utm_term", "Term"]
  ]],
  ["locations", "Locations", [["country", "Countries"], ["region", "States and regions"], ["city", "Cities"]]],
  ["technology", "Technology", [["browser", "Browsers"], ["os", "Operating systems"]]]
];

function reportCards(recorded, tracked = []) {
  const recordedByDimension = new Map(recorded.map(report => [report.column, report]));
  const trackedByDimension = new Map(tracked.map(report => [report.column, report]));
  return groups.map(([id, title, dimensions]) => ({
    id,
    title,
    tabs: dimensions.flatMap(([key, label]) => {
      const trackedReport = trackedByDimension.get(key);
      const report = trackedReport || recordedByDimension.get(key);
      return report ? [{ key, label, metric: trackedReport ? "Tracked visits" : "Click stream", report }] : [];
    })
  })).filter(card => card.tabs.length);
}

module.exports = reportCards;
