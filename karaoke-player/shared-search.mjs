// Shared query history is separate from short-lived YouTube API result reuse.
// No account identifiers are recorded here.
export function recordSharedQuery(stats,query,now=Date.now()){
 if(!Array.isArray(stats.searches))stats.searches=[];
 const normalized=query.trim().toLocaleLowerCase('en-US');
 const existing=stats.searches.find(entry=>entry&&typeof entry.query==='string'&&entry.query.trim().toLocaleLowerCase('en-US')===normalized);
 if(existing){existing.at=now;existing.count=(Number.isSafeInteger(existing.count)&&existing.count>0?existing.count:1)+1;}
 else stats.searches.push({query:query.trim(),at:now,count:1});
}
