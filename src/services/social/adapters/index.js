'use strict';
// Adapter contract:
//   authUrl({clientId, redirectUri, state, verifier}) -> string
//   exchange({clientId, clientSecret, code, redirectUri, verifier}) -> [{external_id, name, token, refresh?, expiresIn?}]
//   sync(account, token) -> {followers, posts[], interactions[]}   unknown metrics stay null, never 0
//   publish?(account, token, {text, imageUrl}) -> external id
//   refresh?({clientId, clientSecret, refresh}) -> {token, refresh?, expiresIn?}
module.exports = {
  facebook: require('./facebook'), instagram: require('./instagram'), youtube: require('./youtube'), tiktok: require('./tiktok'), linkedin: require('./linkedin'),
};
