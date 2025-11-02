#version 460 core

out vec4 FragColor;

in vec3 vertexNormal;
in vec3 vertexWorldPosition;
in vec2 vertexUV;

in mat3 TBN;

in vec4 FragPosLightSpace;

uniform vec3 _CameraPosition;

struct DirectionalLight
{
	vec4 direction;
	vec4 color;

	float intensity;
	float near;
	float far;

	float padding;
};

struct PointLight
{
	vec4 position;
	vec4 color;

	float intensity;
	float near;
	float far;

	float padding;
};

struct SpotLight
{
	vec4 position;
	vec4 direction; 
	vec4 color;

	float intensity;
	float near;
	float far;

	float cutOff;
	float outerCutOff;

	float padding1;
	float padding2;
	float padding3;
};

layout(std140, binding = 5) uniform lightBuffer
{
	int MAX_DIRECTIONAL_LIGHTS;
	int	MAX_POINT_LIGHTS;
	int	MAX_SPOT_LIGHTS;

	int padding;

	DirectionalLight directionalLights[1];
	PointLight pointLights[1];
	SpotLight spotLights[1];
};

uniform sampler2D _Albedo;
uniform sampler2D _Specular;
uniform sampler2D _Roughness;
uniform sampler2D _Metalness;
uniform sampler2D _NormalMap;
uniform sampler2D _EmissiveMap;
uniform sampler2D _GlassMap;

uniform samplerCube _RefractionMap;

uniform samplerCube _IrradianceCubeMap;
uniform samplerCube _PrefilterMap;

uniform sampler2D _BRDFLUT;

uniform vec3 _NonMappedAlbedo;
uniform vec3 _NonMappedSpecular;
uniform float _NonMappedRoughness;
uniform float _NonMappedMetalness;
uniform float _Transparency;
uniform float _IOR;

uniform bool isAlbedo;
uniform bool isSpecular;
uniform bool isRoughness;
uniform bool isMetalness;
uniform bool isNormalMap;
uniform bool isEmissiveMap;
uniform bool isGlassMap;
uniform bool isTransparent;

const float PI = 3.141592;

///////////////////////////////////////////////////////////////////////

/// PBR functions

///////////////////////////////////////////////////////////////////////

float D_GGX(float _DotNH, float _PRoughness)
{
    float a2 = _PRoughness * _PRoughness;
    float f = (_DotNH * a2 - _DotNH) * _DotNH + 1.0;

    return a2 / (PI * f * f);
}

float V_SmithGGXCorrelated(float _DotNV, float _DotNL, float _PRoughness)
{
	float a2 = _PRoughness * _PRoughness;
	float GGXV = _DotNL * sqrt(_DotNV * _DotNV * (1.0 - a2) + a2);
	float GGXL = _DotNV * sqrt(_DotNL * _DotNL * (1.0 - a2) + a2);

	return 0.5 / (GGXV + GGXL);
}

vec3 F_Schlick(float _DotVH, vec3 _F0)
{
	 return _F0 + (vec3(1.0) - _F0) * pow(1.0 - _DotVH, 5.0);
}

vec3 F_SchlickRoughness(float _DotVH, vec3 F0, float roughness)
{
    return F0 + (max(vec3(1.0 - roughness), F0) - F0) * pow(clamp(1.0 - _DotVH, 0.0, 1.0), 5.0);
}   

float Fd_Lambert()
{
	return 1.0 / PI;
}

// optimized V function
float V_SmithGGXCorrelatedFast(float _DotNV, float _DotNL, float _PRoughness)
{
	float GGXV = _DotNL * (_DotNV * (1.0 - _PRoughness) + _PRoughness);
	float GGXL = _DotNV * (_DotNL * (1.0 - _PRoughness) + _PRoughness);

	return 0.5 / (GGXV + GGXL);
}

// Disney Fd function
float F_SchlickForBurley(float _DotVH, float _F0, float _F90)
{
    return _F0 + (_F90 - _F0) * pow(1.0 - _DotVH, 5.0);
}

float Fd_Burley(float _DotNV, float _DotNL, float _DotLH, float _PRoughness)
{
    float f90 = 0.5 + 2.0 * _PRoughness * _DotLH * _DotLH;
    float lightScatter = F_SchlickForBurley(_DotNL, 1.0, f90);
    float viewScatter = F_SchlickForBurley(_DotNV, 1.0, f90);

    return lightScatter * viewScatter * (1.0 / PI);
}

///////////////////////////////////////////////////// Au secoure fuiyez ////////////////////////////////////////////////
vec2 hammersley(uint i, float numSamples)
{
    uint bits = i;
    bits = (bits << 16) | (bits >> 16);
    bits = ((bits & 0x55555555) << 1) | ((bits & 0xAAAAAAAA) >> 1);
    bits = ((bits & 0x33333333) << 2) | ((bits & 0xCCCCCCCC) >> 2);
    bits = ((bits & 0x0F0F0F0F) << 4) | ((bits & 0xF0F0F0F0) >> 4);
    bits = ((bits & 0x00FF00FF) << 8) | ((bits & 0xFF00FF00) >> 8);
    return vec2(i / numSamples, bits / exp2(32));
}

vec3 importanceSampleGGX(vec2 Xi, float roughness, vec3 N)
{
    float a = roughness * roughness;

    // Mapping Xi.x and Xi.y to spherical coordinates (GGX distribution)
    float phi = 2.0 * PI * Xi.x;
    float cosTheta = sqrt((1.0 - Xi.y) / (1.0 + (a * a - 1.0) * Xi.y));
    float sinTheta = sqrt(1.0 - cosTheta * cosTheta);

    // Spherical coordinates to cartesian coordinates
    vec3 H;
    H.x = sinTheta * cos(phi);
    H.y = sinTheta * sin(phi);
    H.z = cosTheta;

    // Transform the normal vector from tangent space to world space
    vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    vec3 tangent = normalize(cross(up, N));
    vec3 bitangent = cross(N, tangent);

    // Convert H from tangent space to world space
    vec3 sampleVec = tangent * H.x + bitangent * H.y + N * H.z;
    return normalize(sampleVec);
}

float GDFG(float _DotNV, float _DotNL, float _A)
{
    float a2 = _A * _A;
    float GGXL = _DotNV * sqrt((-_DotNL * a2 + _DotNL) * _DotNL + a2);
    float GGXV = _DotNL * sqrt((-_DotNV * a2 + _DotNV) * _DotNV + a2);
    return (2 * _DotNL) / (GGXV + GGXL);
}

vec2 DFG(float NoV, float a) {
    vec3 V;
    V.x = sqrt(1.0f - NoV*NoV);
    V.y = 0.0f;
    V.z = NoV;

    vec2 r = vec2(0.0f);
    for (uint i = 0; i < 256; i++) {
        vec2 Xi = hammersley(i, 256);
        vec3 H = importanceSampleGGX(Xi, a, normalize(vertexNormal));
        vec3 L = 2.0f * dot(V, H) * H - V;

        float VoH = clamp(dot(V, H), 0, 1);
        float NoL = clamp(L.z, 0, 1);
        float NoH = clamp(H.z, 0, 1);

        if (NoL > 0.0f) {
            float G = GDFG(NoV, NoL, a);
            float Gv = G * VoH / NoH;
            float Fc = pow(1 - VoH, 5.0f);
            r.x += Gv * (1 - Fc);
            r.y += Gv * Fc;
        }
    }
    return r * (1.0f / 256);
}
///////////////////////////////////////////////////// C'est bon revenez ////////////////////////////////////////////////

vec3 BRDF(vec3 _Vue, vec3 _Normal, vec3 _Light, float _PerceptualRoughness, float _Metalness, vec3 _TextColor, vec3 _Reflectance)
{
	vec3 _F0 = vec3(0.16 * (_Reflectance * _Reflectance));
	_F0 = mix(_F0, _TextColor, _Metalness);

    vec3 halfUnitVec = normalize(_Vue + _Light);

    float dotNV = abs(dot(_Normal, _Vue)) + 1e-5;
    float dotNL = clamp(dot(_Normal, _Light), 0.001, 1.0);
    float dotNH = clamp(dot(_Normal, halfUnitVec), 0.0, 1.0);
    float dotVH = clamp(dot(_Vue, halfUnitVec), 0.0, 1.0);

    // perceptually linear roughness to roughness (see parameterization)
    float roughness = _PerceptualRoughness * _PerceptualRoughness;

    float D = D_GGX(dotNH, roughness);
    vec3  F = F_Schlick(dotVH, _F0);
    float V = V_SmithGGXCorrelatedFast(dotNV, dotNL, roughness);
	//vec3 energyCompensation = 1.0 + _F0 * (1.0 / DFG(dotNV, roughness).y - 1.0);

    // specular BRDF
    vec3 Fr = D * F * V;
	//Fr *= energyCompensation;

    // diffuse BRDF
    vec3 Fd = (1.0 - _Metalness) * _TextColor * Fd_Lambert();

	return Fr + Fd;
}


///////////////////////////////////////////////////////////////////////

/// Light functions

///////////////////////////////////////////////////////////////////////

vec4 CalculateDirectionalLight(DirectionalLight _DirLight, vec3 _Normal)
{
	vec3 l = normalize(vec3(-_DirLight.direction));
	float dotNL = clamp(dot(_Normal, l), 0.0, 1.0);

	return _DirLight.intensity * dotNL * _DirLight.color;
}

float GetSquareFalloffAttenuation(vec3 _PosToLight, float _LightInvRadius)
{
	float distanceSquare = dot(_PosToLight, _PosToLight);
	float factor = distanceSquare * _LightInvRadius * _LightInvRadius;
	float smoothFactor = max(1.0 - factor * factor, 0.0);
	
	return (smoothFactor * smoothFactor) / max(distanceSquare, 1e-4);
}

float GetSpotAngleAttenuation(vec3 _L, vec3 _LightDir, float _CutOff, float _OuterCutOff)
{
	float cosOuter = cos(_OuterCutOff);
	float spotScale = 1.0 / max(cos(_CutOff) - cosOuter, 1e-4);
	float spotOffset = -cosOuter * spotScale;

	float cd = dot(normalize(-_LightDir), _L);
	float attenuation = clamp(cd * spotScale + spotOffset, 0.0, 1.0);

	return attenuation * attenuation;
}

vec4 CalculateSpotLight(SpotLight _SpotLight, vec3 _Normal, vec3 _WorldPosition)
{
	vec3 posToLight = vec3(_SpotLight.position) - _WorldPosition;
	vec3 l = normalize(posToLight);
	float dotNL = clamp(dot(_Normal, l), 0.0, 1.0);

	float attenuation = GetSquareFalloffAttenuation(posToLight, 1.0 / 10000.0);
	attenuation *= GetSpotAngleAttenuation(l, vec3(_SpotLight.direction), _SpotLight.cutOff, _SpotLight.outerCutOff);

	return (_SpotLight.intensity * attenuation * dotNL) * _SpotLight.color;
}

vec4 CalculatePointLight(PointLight _PointLight, vec3 _Normal, vec3 _WorldPosition)
{
	vec3 posToLight = vec3(_PointLight.position) - _WorldPosition;
	vec3 l = normalize(posToLight);
	float dotNL = clamp(dot(_Normal, l), 0.0, 1.0);

	float attenuation = GetSquareFalloffAttenuation(posToLight,  1.0 / 10000.0);

	return (_PointLight.intensity * attenuation * dotNL) * _PointLight.color;
}

///////////////////////////////////////////////////////////////////////

/// Shadows functions

///////////////////////////////////////////////////////////////////////

//float DirectionalLightShadowCalculation(vec4 fragPosLightSpace, DirectionalLight light, vec3 normal)
//{
//	vec3 projCoords = fragPosLightSpace.xyz / fragPosLightSpace.w;
//
//	projCoords = projCoords * 0.5 + 0.5;
//    // get closest depth value from light's perspective (using [0,1] range fragPosLight as coords)
//    float closestDepth = texture(_DirLightShadowMap, projCoords.xy).r; 
//    // get depth of current fragment from light's perspective
//    float currentDepth = projCoords.z;
//    // check whether current frag pos is in shadow
//
//	float bias = max(0.025 * (1.0 - dot(normal, vec3(-light.direction))), 0.0005);
//	float shadow = currentDepth - bias > closestDepth  ? 1.0 : 0.0;  
//
//    return shadow;
//}
//
//float SpotLightShadowCalculation(vec4 fragPosLightSpace, SpotLight light, vec3 normal)
//{
//	vec3 projCoords = fragPosLightSpace.xyz / fragPosLightSpace.w;
//
//	projCoords = projCoords * 0.5 + 0.5;
//    // get closest depth value from light's perspective (using [0,1] range fragPosLight as coords)
//    float closestDepth = texture(_SpotLightShadowMap, projCoords.xy).r; 
//    // get depth of current fragment from light's perspective
//    float currentDepth = projCoords.z;
//    // check whether current frag pos is in shadow
//
//	float bias = max(0.00025 * (1.0 - dot(normal, vec3(-light.direction))), 0.000005);
//	float shadow = currentDepth - bias > closestDepth  ? 1.0 : 0.0;  
//
//    return shadow;
//}
//
//float PointLightShadowCalculation(vec3 fragPos, PointLight _PointLight)
//{
//	vec3 fragToLight = fragPos - vec3(_PointLight.position);
//	float closestDepth = texture(_PointLightShadowMap, fragToLight).r;
//	closestDepth *= _PointLight.far;
//    float currentDepth = length(fragToLight);
//    float bias = 0.05; 
//    float shadow = currentDepth - bias > closestDepth ? 1.0 : 0.0;
//
//    return shadow;
//}

///////////////////////////////////////////////////////////////////////

/// Main function

///////////////////////////////////////////////////////////////////////

void main()
{
	vec3 albedo = vec3(0);
	vec3 specular = vec3(0);;
	float roughness = 0;
	float metalness = 0;
	vec3 emissive = vec3(0);

	if(isAlbedo == true)
		albedo = pow(texture(_Albedo, vertexUV).rgb, vec3(2.2));
	else
		albedo = _NonMappedAlbedo;

	if(isSpecular == true)
		specular = pow(texture(_Specular, vertexUV).rgb, vec3(2.2));
	else
		specular = _NonMappedSpecular;

	if(isRoughness == true)
		roughness = texture(_Roughness, vertexUV).r;
	else
		roughness = _NonMappedRoughness;

	if(isMetalness == true)
		metalness = texture(_Metalness, vertexUV).r;
	else
		metalness = _NonMappedMetalness;

	vec3 normal;

	if(isNormalMap == true)
	{
		normal = texture(_NormalMap, vertexUV).rgb;

		// Can be optimized by moving all in vertex
		normal = normal * 2.0 - 1.0;
		normal = normalize(TBN * normal);
	}
	else
	{
		normal = normalize(vertexNormal);
	}
	
	if(isEmissiveMap == true)
	{
		emissive = pow(texture(_EmissiveMap, vertexUV).rgb, vec3(2.2));
	}

	vec3 V = normalize(_CameraPosition - vertexWorldPosition);
	
	//float shadow = 0.f;
	vec4 globalLight = vec4 (0.f);
	vec4 finalLight = vec4(0.f);
	vec3 brdf = vec3(0.f);

	int i = 0;

	vec4 LightOutput = vec4(0.0);

	while (i < MAX_DIRECTIONAL_LIGHTS)
	{
		//shadow = DirectionalLightShadowCalculation(FragPosLightSpace, directionalLights[i], normal);

		globalLight = CalculateDirectionalLight(directionalLights[i], normal);
		finalLight = globalLight;// * (1.0 - shadow);

		brdf = BRDF(V, normal, -normalize(vec3(directionalLights[i].direction)), roughness, metalness, albedo, specular);

		LightOutput += vec4(brdf, 1.0) * finalLight;

		++i;
	}

	i = 0;

	while (i < MAX_SPOT_LIGHTS)
	{
		//shadow = SpotLightShadowCalculation(FragPosLightSpace, spotLights[i], normal);

		globalLight = CalculateSpotLight(spotLights[i], normal, vertexWorldPosition);
		finalLight = globalLight;// * (1.0 - shadow);

		if (finalLight.x > 0.0 && finalLight.y > 0.0 && finalLight.z > 0.0)
		{
			brdf = BRDF(V, normal, normalize(vec3(spotLights[i].position) - vec3(vertexWorldPosition)), roughness, metalness, albedo, specular);
			LightOutput += vec4(brdf, 1.0) * finalLight;
		}
		++i;
	}

	i = 0;

	while (i < MAX_POINT_LIGHTS)
	{
		//shadow = PointLightShadowCalculation(vertexWorldPosition, pointLights[i]);

		globalLight = CalculatePointLight(pointLights[i], normal, vertexWorldPosition);
		finalLight = globalLight;// * (1.0 - shadow);

		if (finalLight.x > 0.0 && finalLight.y > 0.0 && finalLight.z > 0.0)
		{
			brdf = BRDF(V, normal, normalize(vec3(pointLights[i].position) - vec3(vertexWorldPosition)), roughness, metalness, albedo, specular);
			LightOutput += vec4(brdf, 1.0) * finalLight;
		}

		++i;
	}

	// IBL

	vec3 _F0 = vec3(0.16 * (specular * specular));
	_F0= mix(_F0, albedo, metalness);

	vec3 F = F_SchlickRoughness(max(dot(normal, V), 0.0), _F0, roughness);

	vec3 kS = F;
	vec3 kD = 1.0 - kS;
	kD *= 1.0 - metalness;

	vec3 irraAmbiant = texture(_IrradianceCubeMap, normal).rgb;
	vec3 diffuse = irraAmbiant * albedo;

	////////////////////////////////////////////////

	vec3 reflectVector = reflect(-V, normal);

	const float MAX_REFLECTION_LOD = 4.0;

	vec3 prefiltredColor = textureLod(_PrefilterMap, reflectVector, roughness * MAX_REFLECTION_LOD).rgb;
	vec2 envBRDF = texture(_BRDFLUT, vec2(max(dot(normal, V), 0.0), roughness)).rg;

	vec3 spec = prefiltredColor * (F * envBRDF.x + envBRDF.y);

	vec4 ambiantLight = vec4((kD * diffuse + spec), 1.0);

	vec4 finalColor = (ambiantLight + LightOutput);
	
	if (isEmissiveMap)
		finalColor += vec4(emissive, 1.0);

	float verifGlass = abs(texture(_GlassMap, vertexUV).r - 1.0);

	if ((isTransparent && !isGlassMap) || (isTransparent && isGlassMap && verifGlass < 0.5))
	{
		vec3 I = normalize(vertexWorldPosition.xyz - _CameraPosition);
		vec3 refracted = refract(I, normal, 1.0/_IOR);
		vec4 refractedColor = texture(_RefractionMap, refracted);

		vec4 test = mix(vec4(pow(finalColor.rgb, vec3(1/2.2)), 1.0), refractedColor, _Transparency);

		FragColor = test;
	}
	else
	{
		FragColor = finalColor;
	}
}