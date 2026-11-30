#version 420

// required by GLSL spec Sect 4.5.3 (though nvidia does not, amd does)
precision highp float;

///////////////////////////////////////////////////////////////////////////////
// Material
///////////////////////////////////////////////////////////////////////////////
uniform vec3 material_color = vec3(1, 1, 1);
uniform float material_metalness = 0;
uniform float material_fresnel = 0;
uniform float material_shininess = 0;
uniform vec3 material_emission = vec3(0);

uniform int has_color_texture = 0;
layout(binding = 0) uniform sampler2D colorMap;
uniform int has_emission_texture = 0;
layout(binding = 5) uniform sampler2D emissiveMap;

///////////////////////////////////////////////////////////////////////////////
// Environment
///////////////////////////////////////////////////////////////////////////////
layout(binding = 6) uniform sampler2D environmentMap;
layout(binding = 7) uniform sampler2D irradianceMap;
layout(binding = 8) uniform sampler2D reflectionMap;
uniform float environment_multiplier;
layout(binding = 9) uniform sampler2D ssaoTexture;
uniform int useSSAO = 0;
uniform mat4 projectionMatrix;

///////////////////////////////////////////////////////////////////////////////
// Light source
///////////////////////////////////////////////////////////////////////////////
uniform vec3 point_light_color = vec3(1.0, 1.0, 1.0);
uniform float point_light_intensity_multiplier = 50.0;

///////////////////////////////////////////////////////////////////////////////
// Constants
///////////////////////////////////////////////////////////////////////////////
#define PI 3.14159265359

///////////////////////////////////////////////////////////////////////////////
// Input varyings from vertex shader
///////////////////////////////////////////////////////////////////////////////
in vec2 texCoord;
in vec3 viewSpaceNormal;
in vec3 viewSpacePosition;

///////////////////////////////////////////////////////////////////////////////
// Input uniform variables
///////////////////////////////////////////////////////////////////////////////
uniform mat4 viewInverse;
uniform vec3 viewSpaceLightPosition;

// Shadow mapping
// in vec4 shadowMapCoord;
layout(binding = 10) uniform sampler2DShadow shadowMapTex;

uniform vec3 viewSpaceLightDir;
uniform float spotOuterAngle;
uniform float spotInnerAngle;
uniform int useSpotLight;
uniform int useSoftFalloff;

in vec4 shadowMapCoord;

///////////////////////////////////////////////////////////////////////////////
// Output color
///////////////////////////////////////////////////////////////////////////////
layout(location = 0) out vec4 fragmentColor;



vec3 calculateDirectIllumiunation(vec3 wo, vec3 n, vec3 base_color)
{
	// float depth = texture(shadowMapTex, shadowMapCoord.xy / shadowMapCoord.w).x;
	float visibility = textureProj(shadowMapTex, shadowMapCoord);

	float attenuation = 1.0;
	if(useSpotLight == 1)
	{
		vec3 posToLight = normalize(viewSpaceLightPosition - viewSpacePosition);
		float cosAngle = dot(posToLight, -viewSpaceLightDir);

		if(useSoftFalloff == 0)
		{
			// Spotlight with hard border:
			attenuation = (cosAngle > spotOuterAngle) ? 1.0 : 0.0;
		}
		else
		{
			// Spotlight with soft border:
			attenuation = smoothstep(spotOuterAngle, spotInnerAngle, cosAngle);
		}

		visibility *= attenuation;
	}

	vec3 direct_illum = base_color;

	vec3 wi = normalize(viewSpaceLightPosition - viewSpacePosition);
	float distanceToLight = length(viewSpaceLightPosition - viewSpacePosition);
	vec3 Li = point_light_intensity_multiplier * point_light_color /
			(distanceToLight * distanceToLight);

	float dot_n_wi = dot(n, wi);
	if(dot_n_wi <= 0.0)
	{
		return vec3(0.0);
	}

	vec3 diffuse_term = base_color * (1.0 / PI) * dot_n_wi * Li;
	//return diffuse_term;

	vec3 wh = normalize(wi + wo);

	float nDotWh = max(dot(n, wh), 0.0001);
	float woDotWh = max(dot(wo, wh), 0.0001);
	float nDotWo = max(dot(n, wo), 0.0001);
	float nDotWi = max(dot(n, wi), 0.0001);

	float F = material_fresnel 
		+ (1.0 - material_fresnel) 
		* pow(1.0 - dot(wh, wi), 5.0);

	float D = ((material_shininess + 2.0) / (2.0 * PI)) 
		* pow(nDotWh, material_shininess);

	float G1 = 2.0 * nDotWh * nDotWo / woDotWh;
	float G2 = 2.0 * nDotWh * nDotWi / woDotWh;
	float G = min(1.0, min(G1, G2));

	float brdf = (F * D * G) / (4.0 * nDotWo * nDotWi);

	//return brdf * nDotWi * Li;

	vec3 dielectric_term = brdf * nDotWi*Li + (1.0-F) * diffuse_term;
	vec3 metal_term = brdf * base_color * nDotWi*Li;
	direct_illum = material_metalness * metal_term + (1.0-material_metalness) * dielectric_term * visibility;

	return direct_illum;
}

vec3 calculateIndirectIllumination(vec3 wo, vec3 n, vec3 base_color)
{
	vec3 indirect_illum = vec3(0.f);
	float ssao = 1.0;
	if(useSSAO == 1)
	{
		vec4 clipPosition = projectionMatrix * vec4(viewSpacePosition, 1.0);
		vec2 screenUV = clipPosition.xy / clipPosition.w * 0.5 + 0.5;
		ssao = texture(ssaoTexture, screenUV).r;
	}

	// Calculate the world-space position of this fragment on the near plane
	vec3 nws = vec3(viewInverse * vec4(-n, 0.0f));
	vec3 dir = nws;

	float theta = acos(max(-1.0f, min(1.0f, dir.y)));
	float phi = atan(dir.z, dir.x);
	if(phi < 0.0f)
	{
		phi = phi + 2.0f * PI;
	}

	vec2 lookup = vec2(phi / (2.0 * PI), 1 - theta / PI);
	indirect_illum = environment_multiplier * texture(irradianceMap, lookup).rgb;

	vec3 diffuse_term = base_color * (1.0f / PI) * indirect_illum;

	vec3 wi = normalize(reflect(-wo, n));
	vec3 wr = normalize(vec3(viewInverse * vec4(wi, 0.0f)));
	
	theta = acos(max(-1.0f, min(1.0f, wr.y)));
	phi = atan(wr.z, wr.x);
	if(phi < 0.0f)
	{
		phi = phi + 2.0f * PI;
	}
	lookup = vec2(phi / (2.0f * PI), 1 - theta / PI);

	float roughness = sqrt(sqrt(2.0f/(material_shininess + 2.0f)));
	vec3 Li = environment_multiplier * textureLod(reflectionMap, lookup, roughness * 7.0f).rgb;
	
	vec3 wh = normalize(wi + wo);
	float wodotwh = max(0.0f, dot(wo, wh));
	float F = material_fresnel + (1.0f - material_fresnel) * pow(1.0f - wodotwh, 5.0f);

	vec3 dielectric_term =  F * Li + (1.0f-F) * diffuse_term;
	vec3 metal_term = F * base_color * Li;

	indirect_illum = (material_metalness * metal_term + (1.0f-material_metalness) * dielectric_term) * ssao;
	return indirect_illum;
}

void main()
{
	float visibility = 1.0;
	float attenuation = 1.0;

	vec3 wo = -normalize(viewSpacePosition);
	vec3 n = normalize(viewSpaceNormal);

	vec3 base_color = material_color;
	if(has_color_texture == 1)
	{
		base_color = base_color * texture(colorMap, texCoord).rgb;
	}

	// Direct illumination
	vec3 direct_illumination_term = visibility * calculateDirectIllumiunation(wo, n, base_color);

	// Indirect illumination
	vec3 indirect_illumination_term = calculateIndirectIllumination(wo, n, base_color);

	///////////////////////////////////////////////////////////////////////////
	// Add emissive term. If emissive texture exists, sample this term.
	///////////////////////////////////////////////////////////////////////////
	vec3 emission_term = material_emission * material_color;
	if(has_emission_texture == 1)
	{
		emission_term = texture(emissiveMap, texCoord).rgb;
	}

	vec3 shading = direct_illumination_term + indirect_illumination_term + emission_term;

	fragmentColor = vec4(shading, 1.0);
	return;
}
