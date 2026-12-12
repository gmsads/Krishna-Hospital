export const getAuthHeaders = (extra = {}) => {
  const token = localStorage.getItem('kh_auth_token');
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};

export const waFetch = (url, options = {}) => {
  const headers = getAuthHeaders(options.headers || {});
  return fetch(url, { ...options, headers });
};
